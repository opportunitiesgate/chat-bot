'use client'

// Messages between the widget (in its iframe) and the host page (opportunitiesgate-front): its
// state and size, suggested opportunities to open, and website actions (src/lib/assistant-actions/
// bridge.ts there). Sent only to the framing origin, and only if it is allowed; replies are read
// only from the parent window and that origin.
// Relative imports (not "@/"), so node --test can load this module (tests/host-bridge.test.mjs).
import { isAllowedOrigin } from './embed-origins.ts'
import { type ActionResult, type PageContext, parsePageContext, readActionResult } from './website-actions.ts'

/** The framing page's origin, or null when not framed or not allowed. */
export function parentOrigin(allowedOrigins: string[]): string | null {
  if (window.parent === window) return null
  const framing = window.location.ancestorOrigins?.[0] ?? (document.referrer ? new URL(document.referrer).origin : null)
  return framing && isAllowedOrigin(framing, allowedOrigins) ? framing : null
}

/** Returns false when there is no allowed host to send to. */
export function postToHost(message: unknown, allowedOrigins: string[]): boolean {
  const origin = parentOrigin(allowedOrigins)
  if (origin) window.parent.postMessage(message, origin)
  return origin !== null
}

export interface HostBridge {
  /** The host page and its targets, or null (no host, feature off, or no answer in time). */
  getTargets(): Promise<PageContext | null>
  /** Asks the host to run a signed action; null if it never answers (e.g. it navigated away). */
  run(token: string, confirmed: boolean): Promise<ActionResult | null>
  stop(): void
}

// A page with the bridge answers get-targets at once; past this the question goes on without
// actions. A page that doesn't answer (an older site without the bridge) isn't asked again for the
// rest of the session, so at most one question waits.
const TARGETS_TIMEOUT_MS = 300
// Steps wait up to 5 s each for their targets; a long plan can take a while.
const RUN_TIMEOUT_MS = 120_000

let counter = 0
const requestId = () => `w${Date.now().toString(36)}${(counter++).toString(36)}`

export function createHostBridge(allowedOrigins: string[]): HostBridge {
  // null: not asked yet; false: the host never answered, so it has no bridge.
  let hostAnswers: boolean | null = null

  function request(message: Record<string, unknown>, replyType: string, timeoutMs: number): Promise<unknown> {
    const origin = parentOrigin(allowedOrigins)
    if (!origin) return Promise.resolve(null)
    const id = requestId()
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => finish(null), timeoutMs)
      function onMessage(event: MessageEvent) {
        if (event.origin !== origin || event.source !== window.parent) return
        const data = event.data as Record<string, unknown> | null
        if (data && data.type === replyType && data.requestId === id) finish(data)
      }
      function finish(value: unknown) {
        window.clearTimeout(timer)
        window.removeEventListener('message', onMessage)
        resolve(value)
      }
      window.addEventListener('message', onMessage)
      window.parent.postMessage({ ...message, requestId: id }, origin)
    })
  }

  return {
    async getTargets() {
      if (hostAnswers === false) return null
      const reply = (await request({ type: 'assistant:get-targets' }, 'assistant:targets', TARGETS_TIMEOUT_MS)) as Record<
        string,
        unknown
      > | null
      // Only a reply proves the host has the bridge; a later timeout (a slow moment) doesn't undo that.
      if (reply) hostAnswers = true
      else if (hostAnswers === null) hostAnswers = false
      if (!reply || reply.available !== true) return null
      const page = parsePageContext({ ...(reply.page as object), targets: reply.targets })
      return page && page.targets.length > 0 ? page : null
    },
    async run(token, confirmed) {
      // `confirmed` only when the visitor pressed Do it on this action's card.
      const reply = await request({ type: 'assistant:run', token, confirmed }, 'assistant:result', RUN_TIMEOUT_MS)
      return readActionResult(reply)
    },
    stop() {
      postToHost({ type: 'assistant:stop' }, allowedOrigins)
    },
  }
}
