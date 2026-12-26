// Website actions (opportunitiesgate/chat-bot#17): the assistant acts on the host page (search,
// open, fill…). The page lists its interactive components ("targets"); the AI server plans steps on
// them and signs the result; the widget passes the signed token back to the page unchanged, after
// the visitor's [Do it] when the action needs it. The widget never builds or edits steps itself.
// Plain TypeScript, so it runs on the server (routes) and in node --test.

export type TargetRole = 'button' | 'link' | 'textbox' | 'select' | 'toggle' | 'disclosure' | 'pagination' | 'scrollable'

const ROLES: readonly string[] = ['button', 'link', 'textbox', 'select', 'toggle', 'disclosure', 'pagination', 'scrollable']

/**
 * The operations a website action may contain: the same strict whitelist as the AI server and the
 * site (assistant-contract.md). An action with any other operation is dropped whole.
 * `compose` is run by the widget only: it fills the chat input and never sends.
 */
export const OPERATIONS: readonly string[] = [
  'navigate', 'highlight', 'focus', 'click', 'fill', 'clear', 'select', 'check', 'open', 'close',
  'next', 'previous', 'go', 'wait', 'scroll', 'submit', 'compose',
]

/** The chat response's reading of the visitor's message (absent: an AI server that doesn't send it). */
export type Intent = 'answer' | 'action' | 'both' | 'unclear'

export function parseIntent(value: unknown): Intent | undefined {
  return value === 'answer' || value === 'action' || value === 'both' || value === 'unclear' ? value : undefined
}

/** Longest text a compose step may put in the chat input. */
export const MAX_COMPOSE = 2000

export interface PageTarget {
  id: string
  role: TargetRole
  label: string
  options?: { value: string; label?: string }[]
  value?: string | number | boolean
  href?: string
  sensitivity: 'safe' | 'confirm'
}

/** The page the visitor is on, as the host page lists it (`assistant:targets`). */
export interface PageContext {
  path: string
  locale: string
  /** The visitor's screen, as the site reports it (optional, for older sites). */
  viewport?: 'mobile' | 'desktop'
  targets: PageTarget[]
}

/** A step of a planned action, for showing it to the visitor (the page runs the signed copy). */
export interface WebsiteActionStep {
  op: string
  target?: string
  page?: string
  /** A navigate step's route parameters (e.g. the opportunity's slug), for showing what opens. */
  params?: Record<string, string>
  value?: string | number | boolean
}

export interface WebsiteAction {
  id: string
  label: string
  /** "before": the visitor presses Do it first; "none": it runs straight away. */
  confirm: 'none' | 'before'
  steps: WebsiteActionStep[]
  token: string
  expiresAt: string
}

/** One step's outcome, from the page (`assistant:result`). */
export interface StepResult {
  index: number
  op: string
  status: 'done' | 'skipped' | 'failed'
  reason?: string
}

export interface ActionResult {
  ok: boolean
  error?: string
  results: StepResult[]
}

// Same limits as the AI server's request model (rag-getway app/models.py): a page beyond them is
// dropped rather than failing the question.
const MAX_TARGETS = 200
const MAX_OPTIONS = 300
const TARGET_ID = /^[\w.:/-]{1,120}$/

const cut = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' ? value.slice(0, max) : undefined

/** The page context from an untrusted request body, cleaned to what the AI server accepts, or undefined. */
export function parsePageContext(value: unknown): PageContext | undefined {
  if (!value || typeof value !== 'object') return undefined
  const page = value as Record<string, unknown>
  const path = cut(page.path, 300)
  const locale = cut(page.locale, 10)
  if (path === undefined || locale === undefined || !Array.isArray(page.targets)) return undefined

  const targets = page.targets.slice(0, MAX_TARGETS).flatMap((item): PageTarget[] => {
    if (!item || typeof item !== 'object') return []
    const target = item as Record<string, unknown>
    if (typeof target.id !== 'string' || !TARGET_ID.test(target.id)) return []
    if (typeof target.role !== 'string' || !ROLES.includes(target.role)) return []
    const clean: PageTarget = {
      id: target.id,
      role: target.role as TargetRole,
      label: cut(target.label, 200) ?? '',
      sensitivity: target.sensitivity === 'confirm' ? 'confirm' : 'safe',
    }
    if (Array.isArray(target.options)) {
      clean.options = target.options.slice(0, MAX_OPTIONS).flatMap((option) => {
        if (!option || typeof option !== 'object' || typeof option.value !== 'string') return []
        const label = cut(option.label, 200)
        return [{ value: option.value.slice(0, 200), ...(label !== undefined ? { label } : {}) }]
      })
    }
    if (typeof target.value === 'boolean' || typeof target.value === 'number') clean.value = target.value
    else if (typeof target.value === 'string') clean.value = target.value.slice(0, 200)
    const href = cut(target.href, 500)
    if (href !== undefined) clean.href = href
    return [clean]
  })
  const viewport = page.viewport === 'mobile' || page.viewport === 'desktop' ? page.viewport : undefined
  return { path, locale, ...(viewport ? { viewport } : {}), targets }
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

/** Website actions from the AI server's `actions`, validated; anything else is dropped. */
export function toWebsiteActions(value: unknown): WebsiteAction[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): WebsiteAction[] => {
    if (!item || typeof item !== 'object' || item.type !== 'website_action') return []
    const { id, label, token, expiresAt, preview } = item as Record<string, unknown>
    const { confirm, steps } = (preview && typeof preview === 'object' ? preview : {}) as Record<string, unknown>
    if (!text(id) || !text(label) || !text(token) || !text(expiresAt) || !Array.isArray(steps)) return []
    const shown = steps.map(toStep)
    // Strict whitelist: one unknown (or malformed) step and the whole action is dropped.
    if (shown.length === 0 || shown.some((step) => step === null)) return []
    return [
      {
        id,
        label,
        token,
        expiresAt,
        // Anything but an explicit "none" asks the visitor first.
        confirm: confirm === 'none' ? 'none' : 'before',
        steps: shown as WebsiteActionStep[],
      },
    ]
  })
}

function toStep(step: unknown): WebsiteActionStep | null {
  if (!step || typeof step !== 'object') return null
  const { op, target, page, params, value } = step as Record<string, unknown>
  if (typeof op !== 'string' || !OPERATIONS.includes(op)) return null
  if (op === 'compose' && (typeof value !== 'string' || value.length > MAX_COMPOSE)) return null
  const cleanParams =
    params && typeof params === 'object' && !Array.isArray(params)
      ? Object.fromEntries(
          Object.entries(params as Record<string, unknown>).flatMap(([key, item]) =>
            typeof item === 'string' || typeof item === 'number' ? [[key.slice(0, 50), String(item).slice(0, 200)]] : [],
          ),
        )
      : undefined
  return {
    op,
    ...(typeof target === 'string' ? { target } : {}),
    ...(typeof page === 'string' ? { page } : {}),
    ...(cleanParams && Object.keys(cleanParams).length > 0 ? { params: cleanParams } : {}),
    ...(typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? { value } : {}),
  }
}

/** The text a compose step puts in the chat input once the page reports success, or null. */
export function composeText(action: WebsiteAction): string | null {
  const step = action.steps.findLast((item) => item.op === 'compose')
  return step && typeof step.value === 'string' ? step.value : null
}

/** True when every step is compose: nothing happens on the page, so the widget stays open. */
export function onlyCompose(action: WebsiteAction): boolean {
  return action.steps.every((step) => step.op === 'compose')
}

/** The page's reply to `assistant:run`, validated, or null. */
export function readActionResult(value: unknown): ActionResult | null {
  if (!value || typeof value !== 'object') return null
  const reply = value as Record<string, unknown>
  if (typeof reply.ok !== 'boolean' || !Array.isArray(reply.results)) return null
  const results = reply.results.flatMap((item): StepResult[] => {
    if (!item || typeof item !== 'object') return []
    const { index, op, status, reason } = item as Record<string, unknown>
    if (typeof index !== 'number' || typeof op !== 'string') return []
    if (status !== 'done' && status !== 'skipped' && status !== 'failed') return []
    return [{ index, op, status, ...(typeof reason === 'string' ? { reason } : {}) }]
  })
  return { ok: reply.ok, ...(typeof reply.error === 'string' ? { error: reply.error } : {}), results }
}

/** Why an action didn't run or stopped: a key of the widget's `websiteAction.failures` texts. */
export type FailureKey = 'expired' | 'used' | 'confirm' | 'busy' | 'stopped' | 'notFound' | 'unavailable' | 'noPage' | 'generic'

export function failureKey(result: ActionResult | null): FailureKey {
  if (!result) return 'noPage'
  if (result.error === 'expired') return 'expired'
  if (result.error === 'used') return 'used'
  if (result.error === 'needs-confirmation') return 'confirm'
  if (result.error === 'busy') return 'busy'
  if (result.error === 'unavailable') return 'unavailable'
  if (result.error) return 'generic'
  const failed = result.results.find((step) => step.status === 'failed')
  if (failed?.reason === 'stopped' || result.results.some((step) => step.reason === 'stopped')) return 'stopped'
  if (failed?.reason === 'unknown-target') return 'notFound'
  if (failed?.reason === 'needs-confirmation') return 'confirm'
  return 'generic'
}
