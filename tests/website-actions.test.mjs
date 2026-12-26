// node --test tests/*.test.mjs  (Node 22.6+ runs the TypeScript module directly)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failureKey, parsePageContext, readActionResult, toWebsiteActions } from '../lib/website-actions.ts'

const page = {
  path: '/opportunities',
  locale: 'en',
  targets: [
    { id: 'search.type', role: 'select', label: 'Type', options: [{ value: 'scholarship', label: 'Scholarship' }], value: 'all', sensitivity: 'safe', operations: ['select'] },
    { id: 'contact.send', role: 'button', label: 'Send', sensitivity: 'confirm' },
  ],
}

test('parsePageContext keeps what the AI server accepts and drops the rest', () => {
  assert.deepEqual(parsePageContext(page), {
    path: '/opportunities',
    locale: 'en',
    targets: [
      { id: 'search.type', role: 'select', label: 'Type', options: [{ value: 'scholarship', label: 'Scholarship' }], value: 'all', sensitivity: 'safe' },
      { id: 'contact.send', role: 'button', label: 'Send', sensitivity: 'confirm' },
    ],
  })
  const messy = parsePageContext({
    ...page,
    targets: [
      { id: 'bad id with spaces', role: 'button', label: 'x' },
      { id: 'ok.one', role: 'script', label: 'x' },
      { id: 'ok.two', role: 'link', label: 'L'.repeat(500), sensitivity: 'never', href: '/x' },
      null,
    ],
  })
  assert.deepEqual(messy.targets, [{ id: 'ok.two', role: 'link', label: 'L'.repeat(200), sensitivity: 'safe', href: '/x' }])
  assert.equal(parsePageContext(null), undefined)
  assert.equal(parsePageContext({ path: '/', locale: 'en' }), undefined)
  assert.equal(parsePageContext({ ...page, targets: Array(500).fill(page.targets[1]) }).targets.length, 200)
})

const action = {
  id: 'act_1',
  type: 'website_action',
  label: 'Search scholarships in Germany',
  preview: {
    summary: 'Search scholarships in Germany',
    confirm: 'none',
    steps: [
      { op: 'select', target: 'search.country', value: 'DE' },
      { op: 'navigate', page: 'contact' },
      { op: 'check', target: 'search.stipend', value: true },
    ],
  },
  requiresConfirmation: false,
  token: 'payload.signature',
  expiresAt: '2026-12-09T12:05:00Z',
}

test('toWebsiteActions keeps website actions only, and asks first unless told "none"', () => {
  const [mapped] = toWebsiteActions([action, { ...action, type: 'send_contact_message' }, { type: 'website_action' }])
  assert.deepEqual(mapped, {
    id: 'act_1',
    label: 'Search scholarships in Germany',
    token: 'payload.signature',
    expiresAt: '2026-12-09T12:05:00Z',
    confirm: 'none',
    steps: [
      { op: 'select', target: 'search.country', value: 'DE' },
      { op: 'navigate', page: 'contact' },
      { op: 'check', target: 'search.stipend', value: true },
    ],
  })
  assert.equal(toWebsiteActions([action]).length, 1)
  assert.equal(toWebsiteActions([{ ...action, preview: { ...action.preview, confirm: 'maybe' } }])[0].confirm, 'before')
  assert.deepEqual(toWebsiteActions('nope'), [])
})

test('readActionResult and failureKey turn the page reply into a message', () => {
  const ok = readActionResult({ type: 'assistant:result', requestId: 'r', ok: true, results: [{ index: 0, op: 'click', status: 'done' }] })
  assert.deepEqual(ok, { ok: true, results: [{ index: 0, op: 'click', status: 'done' }] })
  assert.equal(readActionResult({ ok: 'yes', results: [] }), null)

  assert.equal(failureKey(null), 'noPage')
  assert.equal(failureKey({ ok: false, error: 'expired', results: [] }), 'expired')
  assert.equal(failureKey({ ok: false, error: 'used', results: [] }), 'used')
  assert.equal(failureKey({ ok: false, error: 'needs-confirmation', results: [] }), 'confirm')
  assert.equal(failureKey({ ok: false, error: 'busy', results: [] }), 'busy')
  assert.equal(failureKey({ ok: false, error: 'bad-signature', results: [] }), 'generic')
  assert.equal(
    failureKey({ ok: false, results: [{ index: 0, op: 'click', status: 'failed', reason: 'unknown-target' }] }),
    'notFound',
  )
})

// Assistant contract v2 (opportunitiesgate/chat-bot#27): scroll, submit, compose, scrollable, viewport, intent.
import { composeText, onlyCompose, parseIntent } from '../lib/website-actions.ts'
import { toAssistantMessage } from '../lib/rag-response.ts'

test('parsePageContext accepts role scrollable and the viewport', () => {
  const parsed = parsePageContext({
    path: '/en/opportunities/x',
    locale: 'en',
    viewport: 'mobile',
    targets: [{ id: 'page', role: 'scrollable', label: 'Page', sensitivity: 'safe' }],
  })
  assert.equal(parsed.viewport, 'mobile')
  assert.deepEqual(parsed.targets, [{ id: 'page', role: 'scrollable', label: 'Page', sensitivity: 'safe' }])
  assert.equal(parsePageContext({ ...page, viewport: 'tv' }).viewport, undefined)
  assert.equal('viewport' in parsePageContext(page), false)
})

const v2 = (steps) => ({ ...action, preview: { confirm: 'none', steps } })

test('toWebsiteActions keeps scroll, submit, compose and navigate params, and drops unknown ops whole', () => {
  const [mapped] = toWebsiteActions([
    v2([
      { op: 'navigate', page: 'opportunity', params: { slug: 'erasmus-2027', bad: { x: 1 } } },
      { op: 'scroll', target: 'page', value: 'down' },
      { op: 'submit', target: 'search.query' },
      { op: 'compose', value: 'What documents do I need?' },
    ]),
  ])
  assert.deepEqual(mapped.steps, [
    { op: 'navigate', page: 'opportunity', params: { slug: 'erasmus-2027' } },
    { op: 'scroll', target: 'page', value: 'down' },
    { op: 'submit', target: 'search.query' },
    { op: 'compose', value: 'What documents do I need?' },
  ])
  assert.equal(composeText(mapped), 'What documents do I need?')
  assert.equal(onlyCompose(mapped), false)
  assert.deepEqual(toWebsiteActions([v2([{ op: 'eval', value: 'x' }, { op: 'scroll', target: 'page', value: 'up' }])]), [])
  assert.deepEqual(toWebsiteActions([v2([{ op: 'compose', value: 'x'.repeat(2001) }])]), [])
  assert.deepEqual(toWebsiteActions([v2([{ op: 'compose' }])]), [])
  const [compose] = toWebsiteActions([v2([{ op: 'compose', value: 'Hi' }])])
  assert.equal(onlyCompose(compose), true)
})

test('intent is read from the chat response, unknown values dropped', () => {
  assert.equal(parseIntent('both'), 'both')
  assert.equal(parseIntent('unclear'), 'unclear')
  assert.equal(parseIntent('maybe'), undefined)
  const both = toAssistantMessage({ answer: 'Here it is.', intent: 'both', actions: [action] })
  assert.equal(both.intent, 'both')
  assert.equal(both.websiteActions.length, 1)
  assert.equal(toAssistantMessage({ answer: 'Which one?', intent: 'unclear' }).websiteActions.length, 0)
  assert.equal('intent' in toAssistantMessage({ answer: 'x' }), false)
})
