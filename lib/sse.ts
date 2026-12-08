// Server-Sent Events: a small parser and writer shared by the streaming chat route (server) and the
// chat client (browser). No imports, so it also runs under `node --test` (tests/sse.test.mjs).

export interface SseEvent {
  event: string
  data: string
}

/** Feed decoded text in any chunk sizes; `onEvent` gets each complete event. Call `flush()` at the
 * end of the stream for a last event that has no blank line after it. */
export function createSseParser(onEvent: (event: SseEvent) => void): { push(chunk: string): void; flush(): void } {
  let buffer = ''
  let event = ''
  let data: string[] = []

  function dispatch() {
    if (data.length > 0) onEvent({ event: event || 'message', data: data.join('\n') })
    event = ''
    data = []
  }

  function line(raw: string) {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (text === '') return dispatch()
    if (text.startsWith(':')) return // comment, e.g. a keep-alive ping
    const colon = text.indexOf(':')
    const field = colon === -1 ? text : text.slice(0, colon)
    let value = colon === -1 ? '' : text.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') event = value
    else if (field === 'data') data.push(value)
  }

  return {
    push(chunk: string) {
      buffer += chunk
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        line(buffer.slice(0, newline))
        buffer = buffer.slice(newline + 1)
        newline = buffer.indexOf('\n')
      }
    },
    flush() {
      if (buffer) line(buffer)
      buffer = ''
      dispatch()
    },
  }
}

/** One event in wire format. `data` is sent as JSON on one line. */
export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}
