// node --test tests/*.test.mjs  (Node 22.6+ runs the TypeScript module directly)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSseParser, formatSseEvent } from '../lib/sse.ts'

function parseAll(chunks) {
  const events = []
  const parser = createSseParser((event) => events.push(event))
  for (const chunk of chunks) parser.push(chunk)
  parser.flush()
  return events
}

test('parses events split across arbitrary chunk boundaries', () => {
  const wire = formatSseEvent('text', { text: 'Bonjour, ' }) + formatSseEvent('text', { text: 'مرحبا' }) + formatSseEvent('done', { answer: 'x' })
  for (const size of [1, 2, 3, 7, 1000]) {
    const chunks = []
    for (let i = 0; i < wire.length; i += size) chunks.push(wire.slice(i, i + size))
    const events = parseAll(chunks)
    assert.deepEqual(events.map((e) => e.event), ['text', 'text', 'done'], `chunk size ${size}`)
    assert.deepEqual(JSON.parse(events[1].data), { text: 'مرحبا' })
  }
})

test('handles CRLF, comments, multi-line data and a last event without a blank line', () => {
  const events = parseAll([': ping\r\n\r\nevent: text\r\ndata: a\r\ndata: b\r\n\r\nevent: done\ndata: {"ok":true}'])
  assert.deepEqual(events, [
    { event: 'text', data: 'a\nb' },
    { event: 'done', data: '{"ok":true}' },
  ])
})

test('events without a name are "message"; empty data is skipped', () => {
  assert.deepEqual(parseAll(['data: 1\n\nevent: x\n\n']), [{ event: 'message', data: '1' }])
})

test('formatSseEvent writes one JSON line', () => {
  assert.equal(formatSseEvent('text', { text: 'a\nb' }), 'event: text\ndata: {"text":"a\\nb"}\n\n')
})
