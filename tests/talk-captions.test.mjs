// node --test tests/*.test.mjs  (Node 22.6+ runs the TypeScript module directly)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentState, parseAgentMessage, toCaption, updateCaptions } from '../lib/talk-captions.ts'

test('captions: the visitor by identity, interim then final, one segment', () => {
  const interim = toCaption('s1', { 'lk.segment_id': 'seg-1', 'lk.transcription_final': 'false' }, 'visitor-1', 'visitor-1', ' When is ')
  assert.deepEqual(interim, { segmentId: 'seg-1', speaker: 'user', text: 'When is', final: false })
  const final = toCaption('s2', { 'lk.segment_id': 'seg-1', 'lk.transcription_final': 'true' }, 'visitor-1', 'visitor-1', 'When is the deadline?')
  assert.equal(final.final, true)
  assert.equal(final.segmentId, interim.segmentId)
  const agent = toCaption('s3', {}, 'agent-AJ_1', 'visitor-1', 'One moment, let me check.')
  assert.equal(agent.speaker, 'agent')
  assert.equal(agent.segmentId, 's3') // no segment id: the stream id
})

test('updateCaptions keeps the latest caption of each speaker', () => {
  const user = { segmentId: 'a', speaker: 'user', text: 'Hi', final: true }
  const agent = { segmentId: 'b', speaker: 'agent', text: 'Hello!', final: false }
  const both = updateCaptions(updateCaptions({ user: null, agent: null }, user), agent)
  assert.deepEqual(both, { user, agent })
  const next = { ...agent, text: 'Hello! How can I help?' }
  assert.deepEqual(updateCaptions(both, next), { user, agent: next })
})

test('parseAgentMessage: answers, errors, and anything else ignored', () => {
  const answer = { type: 'answer', answer: 'We never sell your data.', sources: [{ content: 'x', metadata: { title: 'About' } }], suggestions: [], actions: [] }
  assert.deepEqual(parseAgentMessage(JSON.stringify(answer)), {
    type: 'answer',
    response: { answer: answer.answer, sources: answer.sources, suggestions: [], actions: [] },
  })
  assert.deepEqual(parseAgentMessage('{"type":"error","detail":"voice_unavailable"}'), { type: 'error', detail: 'voice_unavailable' })
  assert.deepEqual(parseAgentMessage('{"type":"error","detail":"whatever"}'), { type: 'error', detail: 'unavailable' })
  assert.deepEqual(parseAgentMessage('{"type":"end","reason":"idle"}'), { type: 'end', reason: 'idle' })
  assert.deepEqual(parseAgentMessage('{"type":"end","reason":"x"}'), { type: 'end', reason: 'other' })
  assert.equal(parseAgentMessage('not json'), null)
  assert.equal(parseAgentMessage('{"type":"answer","answer":"  "}'), null)
  assert.equal(parseAgentMessage('{"type":"answer","answer":"x","sources":"all"}'), null)
  assert.equal(parseAgentMessage('{"type":"other"}'), null)
})

test('agentState reads lk.agent.state', () => {
  assert.equal(agentState({ 'lk.agent.state': 'speaking' }), 'speaking')
  assert.equal(agentState({ 'lk.agent.state': 'dancing' }), null)
  assert.equal(agentState(undefined), null)
})
