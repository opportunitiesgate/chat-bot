// Streaming voice (opportunitiesgate/rag-getway#39): a short-lived LiveKit token for one new room,
// made by this app's server after it checked the visitor's embed or site token. The visitor's
// context rides in the token's signed participant metadata, which the browser can't change
// (canUpdateOwnMetadata is off), so the voice agent can trust it. Server only.
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk'

/** What the voice agent needs to answer as the right assistant, for the right visitor. */
export interface VoiceContext {
  assistant: 'opportunity' | 'site'
  /** The opportunity's id for the opportunity assistant; absent for site assistants. */
  opportunityId?: string
  /** The signed-in user's id, or "guest" (from the embed or site token). */
  userId: string
  /** The interface language (en, fr, ar). */
  language: string
}

export interface VoiceRoom {
  /** The LiveKit server's public URL (wss://…). */
  url: string
  token: string
  room: string
}

export interface LiveKitConfig {
  url: string
  apiKey: string
  apiSecret: string
}

/** A token is only for joining: it expires if unused, and the room closes when everyone leaves. */
export const VOICE_TOKEN_TTL = '10m'

/** All three settings, or null: voice streaming is then off. */
export function liveKitConfig(env: Record<string, string | undefined> = process.env): LiveKitConfig | null {
  const url = env.LIVEKIT_URL?.trim()
  const apiKey = env.LIVEKIT_API_KEY?.trim()
  const apiSecret = env.LIVEKIT_API_SECRET?.trim()
  return url && apiKey && apiSecret ? { url, apiKey, apiSecret } : null
}

export async function createVoiceRoom(config: LiveKitConfig, context: VoiceContext): Promise<VoiceRoom> {
  const room = `voice-${crypto.randomUUID()}`
  const token = new AccessToken(config.apiKey, config.apiSecret, {
    identity: `visitor-${crypto.randomUUID()}`,
    ttl: VOICE_TOKEN_TTL,
    metadata: JSON.stringify(context),
  })
  token.addGrant({
    roomJoin: true,
    room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    // The context in the metadata is what the agent trusts: the visitor can't rewrite it.
    canUpdateOwnMetadata: false,
  })
  return { url: config.url, token: await token.toJwt(), room }
}

/** Conversations at once (VOICE_MAX_SESSIONS, like the voice agent's): each takes ~0.6 GB on the VPS. */
export function maxSessions(env: Record<string, string | undefined> = process.env): number {
  const value = Number.parseInt(env.VOICE_MAX_SESSIONS ?? '', 10)
  return Number.isFinite(value) && value >= 1 ? value : 3
}

/** The LiveKit server's API address: wss://voice.example → https://voice.example (ws → http). */
export function apiUrl(url: string): string {
  return url.replace(/^ws(s?):\/\//, 'http$1://')
}

export interface RoomSummary {
  name: string
  numParticipants: number
}

/** Conversations in progress: voice rooms with someone in them (a visitor, the agent, or both). */
export function countConversations(rooms: RoomSummary[]): number {
  return rooms.filter((room) => room.name.startsWith('voice-') && room.numParticipants > 0).length
}

// The check must not hold the visitor up: past this, voice is assumed not full.
const CAPACITY_CHECK_TIMEOUT_MS = 2_000

/**
 * True when every conversation slot is taken, so the visitor hears "busy" at once instead of
 * waiting for an agent that won't come (the agent's worker takes no more than VOICE_MAX_SESSIONS).
 * False when LiveKit doesn't answer in time: the agent's own limit still holds.
 */
export async function voiceIsFull(
  config: LiveKitConfig,
  limit: number = maxSessions(),
  listRooms: () => Promise<RoomSummary[]> = () =>
    new RoomServiceClient(apiUrl(config.url), config.apiKey, config.apiSecret).listRooms(),
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CAPACITY_CHECK_TIMEOUT_MS)
  })
  try {
    const rooms = await Promise.race([listRooms(), timeout])
    return rooms !== null && countConversations(rooms) >= limit
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
