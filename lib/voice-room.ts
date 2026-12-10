// Streaming voice (opportunitiesgate/rag-getway#39): a short-lived LiveKit token for one new room,
// made by this app's server after it checked the visitor's embed or site token. The visitor's
// context rides in the token's signed participant metadata, which the browser can't change
// (canUpdateOwnMetadata is off), so the voice agent can trust it. Server only.
import { AccessToken } from 'livekit-server-sdk'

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
