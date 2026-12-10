// node --test tests/*.test.mjs  (Node 22.6+ runs the TypeScript module directly)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { createVoiceRoom, liveKitConfig } from '../lib/voice-room.ts'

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
