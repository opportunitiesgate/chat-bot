import type { ErrorKey, Locale } from '@/lib/i18n'
import { type HistoryEntry, OPENING_MESSAGE_ID } from '@/lib/chat-history'
import { createSseParser } from '@/lib/sse'
import { VoiceConversation, type VoiceHandlers } from '@/lib/voice-conversation'
import type { Intent, PageContext, WebsiteAction } from '@/lib/website-actions'

export type SourceKind = 'page' | 'organization' | 'web' | 'site'

export interface SourceReference {
  id: string
  title: string
  section?: string
  url?: string
  /** Where the source comes from, when it is not OpportunitiesGate's stored opportunity text:
   * "page" a page the opportunity links to (apply page, organizer's website), "organization" the
   * organization's OpportunitiesGate record, "web" a web search result, "site" one of
   * OpportunitiesGate's own pages (about, contact, legal). */
  kind?: SourceKind
}

/** Another opportunity the RAG server suggests; opening it navigates the host page. */
export interface OpportunitySuggestion {
  opportunityId: string
  title: string
  slug: string
}

/** The OpportunitiesGate site, for links opened outside the host page's iframe. */
export const SITE_URL = 'https://opportunitiesgate.net'

/** The suggested opportunity's page on the OpportunitiesGate site, in the interface language. */
export function opportunityPageUrl(locale: Locale, slug: string): string {
  return `${SITE_URL}/${locale}/opportunities/${encodeURIComponent(slug)}`
}

/** A message to the OpportunitiesGate team drafted by the RAG server; sent only when the user clicks Send. */
export interface ContactAction {
  id: string
  label: string
  subject: string
  message: string
  language: string
  token: string
  expiresAt: string
}

/** What the user confirms: the action's token and their (possibly edited) subject and message. */
export interface ContactMessage {
  token: string
  subject: string
  message: string
  language: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  source: 'text' | 'voice'
  sources?: SourceReference[]
  suggestions?: OpportunitySuggestion[]
  actions?: ContactAction[]
  /** Steps on the host page, signed by the AI server (lib/website-actions.ts). */
  websiteActions?: WebsiteAction[]
  /** How the AI server read the question: `unclear` answers with a clarifying question. */
  intent?: Intent
  /** Browser only: the labels of the page's targets when the question was asked, for showing steps. */
  targetLabels?: Record<string, string>
}

export interface OpportunityAiClient {
  /** `page`: the host page and its targets, so the assistant can act on it when asked to. */
  sendMessage(opportunityId: string, message: string, history?: HistoryEntry[], page?: PageContext | null): Promise<ChatMessage>
  /** Like sendMessage, but `onText` gets the answer so far each time a piece arrives. Falls back to
   * sendMessage when streaming isn't available (site assistants, an AI server without streaming,
   * or a failure before any text arrived). */
  sendMessageStream(
    opportunityId: string,
    message: string,
    history: HistoryEntry[],
    onText: (textSoFar: string) => void,
    page?: PageContext | null,
  ): Promise<ChatMessage>
  createVoiceConversation(opportunityId: string, handlers: VoiceHandlers): VoiceConversation
  sendContactMessage(opportunityId: string, contact: ContactMessage): Promise<void>
}

/** A failed text question, with a translatable reason. */
export class ChatRequestError extends Error {
  constructor(readonly key: ErrorKey) {
    super(key)
  }
}

/** `chatPath` replaces the opportunity chat route, e.g. /api/assistants/site/chat for a site assistant. */
export function createOpportunityAiClient(
  socketUrl: string,
  embedToken?: string,
  language?: Locale,
  chatPath?: string,
): OpportunityAiClient {
  const authHeaders: Record<string, string> = embedToken ? { 'X-Embed-Token': embedToken } : {}
  const client: OpportunityAiClient = {
    async sendMessage(opportunityId, message, history = [], page = null) {
      let response: Response
      try {
        response = await fetch(chatPath ?? `/api/opportunities/${encodeURIComponent(opportunityId)}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          // The interface language: the answer uses it only when the question's language is unclear.
          body: JSON.stringify({ message, language, history, ...(page ? { page } : {}) }),
        })
      } catch {
        throw new ChatRequestError('unreachable')
      }
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        throw new ChatRequestError(response.status === 429 ? 'rateLimited' : response.status === 401 ? 'sessionExpired' : 'generic')
      }
      if (!isChatMessage(data)) throw new ChatRequestError('generic')
      return { ...data, source: 'text' }
    },
    async sendMessageStream(opportunityId, message, history, onText, page = null) {
      // Only the opportunity assistant streams so far, and it can be switched off per deployment.
      if (chatPath || process.env.NEXT_PUBLIC_AI_STREAMING === 'false') {
        return client.sendMessage(opportunityId, message, history, page)
      }
      let response: Response
      try {
        response = await fetch(`/api/opportunities/${encodeURIComponent(opportunityId)}/chat/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ message, language, history, ...(page ? { page } : {}) }),
        })
      } catch {
        return client.sendMessage(opportunityId, message, history, page)
      }
      const isStream = response.ok && response.body && (response.headers.get('Content-Type') ?? '').startsWith('text/event-stream')
      if (!isStream) {
        // 404: the AI server has no streaming route yet. Anything else is a real error.
        if (response.status === 404) return client.sendMessage(opportunityId, message, history, page)
        throw new ChatRequestError(response.status === 429 ? 'rateLimited' : response.status === 401 ? 'sessionExpired' : 'generic')
      }
      return readAnswerStream(response.body!, onText, () => client.sendMessage(opportunityId, message, history, page))
    },
    createVoiceConversation: (opportunityId, handlers) =>
      new VoiceConversation(socketUrl, opportunityId, handlers, authHeaders, language),
    async sendContactMessage(opportunityId, contact) {
      let response: Response
      try {
        response = await fetch(`/api/opportunities/${encodeURIComponent(opportunityId)}/actions/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(contact),
        })
      } catch {
        throw new ChatRequestError('unreachable')
      }
      if (response.ok) return
      const code = await response
        .json()
        .then((data: { code?: unknown }) => data?.code)
        .catch(() => undefined)
      throw new ChatRequestError(
        response.status === 401
          ? 'sessionExpired'
          : code === 'EXPIRED'
            ? 'contactExpired'
            : code === 'LIMIT'
              ? 'contactLimit'
              : code === 'NO_EMAIL'
                ? 'contactNoEmail'
                : 'contactFailed',
      )
    },
  }
  return client
}

/** Reads the chat stream (see app/api/opportunities/[opportunityId]/chat/stream/route.ts) into the
 * final message. Before any text arrived, a broken stream retries without streaming (`fallback`). */
async function readAnswerStream(
  body: ReadableStream<Uint8Array>,
  onText: (textSoFar: string) => void,
  fallback: () => Promise<ChatMessage>,
): Promise<ChatMessage> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let final: ChatMessage | null = null
  let failed = false
  const parser = createSseParser(({ event, data }) => {
    if (final || failed) return
    let payload: unknown = null
    try {
      payload = JSON.parse(data)
    } catch {
      return
    }
    if (event === 'text' && typeof (payload as { text?: unknown })?.text === 'string') {
      text += (payload as { text: string }).text
      onText(text)
    } else if (event === 'done' && isChatMessage(payload)) {
      final = { ...payload, source: 'text' }
    } else if (event === 'error') {
      failed = true
    }
  })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
      if (final || failed) break
    }
    parser.push(decoder.decode())
    parser.flush()
  } catch {
    failed = !final
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  if (final) return final
  if (!text) return fallback()
  // Part of the answer was shown, then the stream broke: report it rather than show half an answer.
  throw new ChatRequestError('generic')
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') return false
  const message = value as Record<string, unknown>
  return typeof message.id === 'string' && message.role === 'assistant' && typeof message.content === 'string'
}

/** Every conversation starts with this message; it is not part of the history sent to the AI server. */
export function createOpeningMessage(content: string): ChatMessage {
  return { id: OPENING_MESSAGE_ID, role: 'assistant', source: 'text', content, createdAt: new Date().toISOString() }
}

export default createOpportunityAiClient
