// node --test tests/*.test.mjs  (Node 22.6+ runs the TypeScript module directly)
// The widget's side of the host-page bridge, with a stand-in `window` and host page.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createHostBridge } from '../lib/host-bridge.ts'

const SITE = 'https://opportunitiesgate.net'
const ALLOWED = [SITE]
let listeners
let sent
let host // how the host page answers each message: (message) => reply | undefined

beforeEach(() => {
  listeners = new Set()
  sent = []
  host = () => undefined
  const parent = {
    postMessage(message, origin) {
      sent.push({ message, origin })
      const reply = host(message)
      if (reply) deliver(reply)
    },
  }
  globalThis.window = {
    parent,
    location: { ancestorOrigins: [SITE] },
    addEventListener: (type, listener) => type === 'message' && listeners.add(listener),
    removeEventListener: (type, listener) => listeners.delete(listener),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  }
  globalThis.document = { referrer: '' }
})

/** A message from the host page (or from someone else, with `from`). */
function deliver(data, from = {}) {
  const event = { data, origin: from.origin ?? SITE, source: from.source ?? window.parent }
  queueMicrotask(() => listeners.forEach((listener) => listener(event)))
}

const targetsReply = (message) => ({
  type: 'assistant:targets',
  requestId: message.requestId,
  available: true,
  page: { path: '/opportunities', locale: 'en' },
  targets: [{ id: 'search.submit', role: 'button', label: 'Find', sensitivity: 'safe' }],
})

test('getTargets asks the host page and returns its targets', async () => {
  host = (message) => (message.type === 'assistant:get-targets' ? targetsReply(message) : undefined)
  const page = await createHostBridge(ALLOWED).getTargets()
  assert.equal(page.path, '/opportunities')
  assert.deepEqual(page.targets.map((target) => target.id), ['search.submit'])
  assert.equal(sent[0].origin, SITE)
})

test('a host that never answers is asked once per session, briefly', async () => {
  const bridge = createHostBridge(ALLOWED)
  const started = Date.now()
  assert.equal(await bridge.getTargets(), null)
  assert.ok(Date.now() - started < 1000, 'the first question waits at most the short timeout')
  assert.equal(await bridge.getTargets(), null)
  assert.equal(sent.length, 1, 'not asked again')
})

test('run passes the token and the confirmation, and reads only the host page reply', async () => {
  host = (message) => {
    if (message.type !== 'assistant:run') return undefined
    // A forged reply from another origin and another window arrive first: both ignored.
    deliver({ type: 'assistant:result', requestId: message.requestId, ok: true, results: [] }, { origin: 'https://evil.example' })
    deliver({ type: 'assistant:result', requestId: message.requestId, ok: true, results: [] }, { source: {} })
    return {
      type: 'assistant:result',
      requestId: message.requestId,
      ok: false,
      error: 'needs-confirmation',
      results: [],
    }
  }
  const result = await createHostBridge(ALLOWED).run('signed-token', true)
  assert.deepEqual(result, { ok: false, error: 'needs-confirmation', results: [] })
  assert.equal(sent[0].message.type, 'assistant:run')
  assert.equal(sent[0].message.token, 'signed-token')
  assert.equal(sent[0].message.confirmed, true)
})

test('stop asks the host page to stop the running action', () => {
  createHostBridge(ALLOWED).stop()
  assert.deepEqual(sent, [{ message: { type: 'assistant:stop' }, origin: SITE }])
})

test('nothing is sent when the framing site is not allowed', async () => {
  window.location.ancestorOrigins = ['https://evil.example']
  const bridge = createHostBridge(ALLOWED)
  assert.equal(await bridge.getTargets(), null)
  assert.equal(await bridge.run('signed-token', true), null)
  bridge.stop()
  assert.equal(sent.length, 0)
})
