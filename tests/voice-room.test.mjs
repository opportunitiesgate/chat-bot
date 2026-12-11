// node --test tests/*.test.mjs  (Node 22.6+ runs the TypeScript module directly)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { apiUrl, countConversations, createVoiceRoom, liveKitConfig, maxSessions, voiceIsFull } from '../lib/voice-room.ts'

// Obviously fake and low-entropy, so CI secret scans leave it alone.
const config = { url: 'wss://voice.example.test', apiKey: 'testkey', apiSecret: 'x'.repeat(48) }

/** Checks an HS256 JWT's signature with the secret and returns its payload. */
function verifyJwt(token, secret) {
  const [header, payload, signature] = token.split('.')
  assert.equal(JSON.parse(Buffer.from(header, 'base64url')).alg, 'HS256')
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest()
  assert.ok(timingSafeEqual(Buffer.from(signature, 'base64url'), expected), 'signed with the API secret')
  return JSON.parse(Buffer.from(payload, 'base64url'))
}

test('liveKitConfig needs all three settings', () => {
  assert.equal(liveKitConfig({ LIVEKIT_URL: 'wss://a', LIVEKIT_API_KEY: 'k' }), null)
  assert.deepEqual(liveKitConfig({ LIVEKIT_URL: ' wss://a ', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's' }), {
    url: 'wss://a',
    apiKey: 'k',
    apiSecret: 's',
  })
})

test('a room token: one new room, the visitor context signed in, no metadata updates', async () => {
  const context = { assistant: 'opportunity', opportunityId: 'opp-1', userId: 'user-7', language: 'fr' }
  const room = await createVoiceRoom(config, context)
  assert.equal(room.url, config.url)
  assert.match(room.room, /^voice-[0-9a-f-]{36}$/)

  const payload = verifyJwt(room.token, config.apiSecret)
  assert.equal(payload.iss, 'testkey')
  assert.match(payload.sub, /^visitor-/)
  assert.deepEqual(JSON.parse(payload.metadata), context)
  assert.deepEqual(payload.video, {
    roomJoin: true,
    room: room.room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: false,
  })
  // Short-lived: about ten minutes.
  assert.ok(payload.exp - payload.nbf <= 600 && payload.exp - payload.nbf > 0)

  const other = await createVoiceRoom(config, context)
  assert.notEqual(other.room, room.room, 'each conversation gets its own room')
})

test('maxSessions and apiUrl', () => {
  assert.equal(maxSessions({}), 3)
  assert.equal(maxSessions({ VOICE_MAX_SESSIONS: '4' }), 4)
  assert.equal(maxSessions({ VOICE_MAX_SESSIONS: '0' }), 3)
  assert.equal(apiUrl('wss://voice.example.test'), 'https://voice.example.test')
  assert.equal(apiUrl('ws://127.0.0.1:7880'), 'http://127.0.0.1:7880')
})

test('countConversations counts voice rooms with someone in them', () => {
  const rooms = [
    { name: 'voice-a', numParticipants: 2 },
    { name: 'voice-b', numParticipants: 1 },
    { name: 'voice-c', numParticipants: 0 },
    { name: 'meeting', numParticipants: 5 },
  ]
  assert.equal(countConversations(rooms), 2)
})

test('voiceIsFull: full at the limit; a failing or slow check is not full', async () => {
  const busy = async () => [
    { name: 'voice-a', numParticipants: 2 },
    { name: 'voice-b', numParticipants: 2 },
    { name: 'voice-c', numParticipants: 2 },
  ]
  assert.equal(await voiceIsFull(config, 3, busy), true)
  assert.equal(await voiceIsFull(config, 4, busy), false)
  assert.equal(await voiceIsFull(config, 1, async () => { throw new Error('unreachable') }), false)
  const started = Date.now()
  assert.equal(await voiceIsFull(config, 1, () => new Promise(() => {})), false)
  assert.ok(Date.now() - started < 3000, 'gives up after the timeout')
})
