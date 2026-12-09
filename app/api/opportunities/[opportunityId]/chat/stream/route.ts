import { NextResponse } from 'next/server'
import { parseHistory } from '@/lib/chat-history'
import { parsePageContext } from '@/lib/website-actions'
import { embedClaimsFromRequest } from '@/lib/embed-token'
import { gatewayErrorMessage, isRagChatResponse, toAssistantMessage } from '@/lib/rag-response'
import { createSseParser, formatSseEvent } from '@/lib/sse'

// The whole answer, not the first text: a stream can stay open while the answer is written.
const AI_TIMEOUT_MS = 180_000

/**
 * The answer as Server-Sent Events while the AI server writes it (rag-getway
 * POST /v1/opportunity/chat/stream). Same checks and request as ../route.ts; the events are:
 *   text   {"text": "…"}           a piece of the answer, in order
 *   done   ChatMessage             the final message (cleaned answer, sources, suggestions, actions)
 *   error  {"error": "…"}          the answer failed after the stream started
 * Errors before the stream starts are JSON with an HTTP status, like ../route.ts. A 404 means the AI
 * server has no streaming route yet; the client then uses ../route.ts.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ opportunityId: string }> },
) {
  const { opportunityId } = await params
  const claims = embedClaimsFromRequest(request, opportunityId)
  if (!claims) {
    return NextResponse.json({ error: 'This assistant session has expired. Please reload the page.' }, { status: 401 })
  }
  const body = await request.json().catch(() => null)
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  const language = typeof body?.language === 'string' && /^[a-z]{2,3}$/.test(body.language) ? body.language : null
  const history = parseHistory(body?.history)
  // The host page's targets, for website actions; malformed ones are dropped, not refused.
  const page = parsePageContext(body?.page)

  if (!message) return NextResponse.json({ error: 'Message is required.' }, { status: 400 })

  const apiUrl = process.env.AI_CHAT_URL ?? 'https://ai-chat.opportunitiesgate.net'
  const apiKey = process.env.CHAT_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'CHAT_API_KEY is not configured.' }, { status: 500 })

  let response: Response
  try {
    response = await fetch(`${apiUrl.replace(/\/$/, '')}/v1/opportunity/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'X-API-Key': apiKey,
        ...(language ? { 'Accept-Language': language } : {}),
      },
      body: JSON.stringify({ opportunityId, userId: claims.userId, message, history, ...(page ? { page } : {}) }),
      // Stops the AI server's work too when the viewer closes the chat.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(AI_TIMEOUT_MS)]),
      cache: 'no-store',
    })
  } catch {
    return NextResponse.json({ error: 'The assistant is unreachable right now.' }, { status: 502 })
  }

  if (!response.ok || !response.body) {
    const data: unknown = await response.json().catch(() => null)
    const retryAfter = response.headers.get('Retry-After')
    return NextResponse.json(
      { error: gatewayErrorMessage(response.status, data) },
      { status: response.status === 200 ? 502 : response.status, headers: retryAfter ? { 'Retry-After': retryAfter } : undefined },
    )
  }

  return new Response(relayAnswer(response.body), {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

/** The AI server's events, passed on as they arrive; `done` becomes the widget's ChatMessage. */
function relayAnswer(upstream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const reader = upstream.getReader()
  let finished = false

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(formatSseEvent(event, data)))
      const parser = createSseParser(({ event, data }) => {
        if (finished) return
        const payload: unknown = (() => {
          try {
            return JSON.parse(data)
          } catch {
            return null
          }
        })()
        if (event === 'text' && payload && typeof (payload as { text?: unknown }).text === 'string') {
          send('text', { text: (payload as { text: string }).text })
        } else if (event === 'done') {
          finished = true
          if (isRagChatResponse(payload)) send('done', toAssistantMessage(payload))
          else send('error', { error: 'The assistant returned an invalid response.' })
        } else if (event === 'error') {
          finished = true
          send('error', { error: gatewayErrorMessage(503, payload) })
        }
      })
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          parser.push(decoder.decode(value, { stream: true }))
        }
        parser.push(decoder.decode())
        parser.flush()
        if (!finished) send('error', { error: 'The answer was interrupted.' })
      } catch {
        if (!finished) send('error', { error: 'The answer was interrupted.' })
      } finally {
        controller.close()
      }
    },
    cancel() {
      // The viewer went away: stop reading, which closes the request to the AI server.
      void reader.cancel()
    },
  })
}
