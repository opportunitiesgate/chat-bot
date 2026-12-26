// Talk mode: a hands-free conversation with the voice agent (opportunitiesgate/voice-agent) over
// LiveKit. The widget's server gives a room token (POST /api/voice/room, checked like the chat
// routes); the agent joins, listens, answers out loud and stops when the visitor talks over it.
// Captions come on lk.transcription, the answers' details on og.answer; the page's context goes to
// the agent on og.page so website actions work by voice.

import type { ErrorKey } from '@/lib/i18n'
import type { PageContext } from '@/lib/website-actions'
import {
  ANSWER_TOPIC,
  type AgentMessage,
  type AgentState,
  type Caption,
  PAGE_TOPIC,
  TRANSCRIPTION_TOPIC,
  agentState,
  parseAgentMessage,
  toCaption,
} from '@/lib/talk-captions'

export type TalkState = 'connecting' | AgentState

export interface TalkHandlers {
  onState(state: TalkState): void
  onCaption(caption: Caption): void
  onMessage(message: AgentMessage): void
  /** The visitor's microphone picks up speech (for the speaking indicator). */
  onUserSpeaking(speaking: boolean): void
  /** The browser blocks the assistant's voice until the visitor taps (iOS Safari after the connection
   * awaits): show a button that calls `startAudio()`. False once it plays. */
  onAudioBlocked?(blocked: boolean): void
  /** The conversation is over; `reason` when it ended on a failure. */
  onEnded(reason?: ErrorKey): void
}

export interface TalkTarget {
  /** { opportunityId } for the opportunity assistant, { assistant } for a site assistant. */
  body: { opportunityId: string } | { assistant: string }
  embedToken?: string
  language: string
  /** The host page and its targets (null: no host page). */
  getPage: () => Promise<PageContext | null>
}

// The agent joins within a second or two; past this, voice isn't working.
const AGENT_JOIN_TIMEOUT_MS = 15_000
// The page is sent when the visitor starts talking, at most this often.
const PAGE_INTERVAL_MS = 2_000

type Room = import('livekit-client').Room

/** POST /api/voice/room failed: 503 means voice isn't set up (no Talk button from then on). */
export class TalkUnavailableError extends Error {
  constructor(readonly key: ErrorKey, readonly permanent: boolean) {
    super(key)
  }
}

export class TalkSession {
  private room: Room | null = null
  private ended = false
  private audioElements: HTMLMediaElement[] = []
  private joinTimer: number | undefined
  private lastPageSent = 0
  /** The agent said it's ending the conversation (time limit, nobody talking). */
  private endAnnounced = false
  /** The page as sent to the agent, for the labels of website action steps. */
  page: PageContext | null = null

  constructor(
    private readonly target: TalkTarget,
    private readonly handlers: TalkHandlers,
  ) {}

  /** Call from the click: the microphone and audio playback need the user's gesture. */
  async start(): Promise<void> {
    this.handlers.onState('connecting')
    let url: string, token: string
    try {
      ;({ url, token } = await this.requestRoom())
    } catch (caught) {
      return this.finish(caught instanceof TalkUnavailableError ? caught.key : 'VOICE_UNAVAILABLE')
    }
    if (this.ended) return
    const { Room, RoomEvent, Track } = await import('livekit-client')
    const room = new Room({ adaptiveStream: false, dynacast: false })
    this.room = room

    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return
      const element = track.attach()
      element.style.display = 'none'
      document.body.appendChild(element)
      this.audioElements.push(element)
    })
    room.on(RoomEvent.ParticipantConnected, () => window.clearTimeout(this.joinTimer))
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => this.handlers.onAudioBlocked?.(!room.canPlaybackAudio))
    room.on(RoomEvent.ParticipantAttributesChanged, (changed, participant) => {
      if (participant === room.localParticipant) return
      const state = agentState(changed)
      if (state) this.handlers.onState(state)
    })
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      const speaking = speakers.includes(room.localParticipant)
      this.handlers.onUserSpeaking(speaking)
      if (speaking) void this.sendPage()
    })
    // The agent left: after announcing it (time limit, nobody talking), or not (a restart, a crash).
    room.on(RoomEvent.ParticipantDisconnected, () => this.finish(this.endAnnounced ? undefined : 'CONNECTION_CLOSED'))
    room.on(RoomEvent.Disconnected, () => this.finish(this.ended ? undefined : 'CONNECTION_CLOSED'))

    room.registerTextStreamHandler(TRANSCRIPTION_TOPIC, (reader, participant) => {
      void (async () => {
        let text = ''
        for await (const chunk of reader) {
          text += chunk
          this.handlers.onCaption(
            toCaption(reader.info.id, reader.info.attributes, participant.identity, room.localParticipant.identity, text),
          )
        }
      })().catch(() => undefined)
    })
    room.registerTextStreamHandler(ANSWER_TOPIC, (reader) => {
      void reader
        .readAll()
        .then((text) => {
          const message = parseAgentMessage(text)
          if (!message) return
          if (message.type === 'error' && message.detail === 'voice_unavailable') return this.finish('VOICE_UNAVAILABLE')
          if (message.type === 'end') {
            this.endAnnounced = true
            return
          }
          this.handlers.onMessage(message)
        })
        .catch(() => undefined)
    })

    try {
      await room.connect(url, token)
    } catch {
      return this.finish('VOICE_UNAVAILABLE')
    }
    // Desktop browsers still count the click that started Talk mode; iOS Safari doesn't after the
    // awaits above, so playback may stay blocked until a tap (onAudioBlocked → startAudio()).
    await room.startAudio().catch(() => undefined)
    this.handlers.onAudioBlocked?.(!room.canPlaybackAudio)
    try {
      await room.localParticipant.setMicrophoneEnabled(true, { echoCancellation: true, noiseSuppression: true, autoGainControl: true })
    } catch {
      return this.finish('MICROPHONE_DENIED')
    }
    if (room.remoteParticipants.size === 0) {
      this.joinTimer = window.setTimeout(() => this.finish('VOICE_UNAVAILABLE'), AGENT_JOIN_TIMEOUT_MS)
    }
    void this.sendPage(true)
  }

  /** From a tap: lets the assistant's voice play where the browser blocked it. */
  async startAudio(): Promise<void> {
    const room = this.room
    if (!room) return
    await room.startAudio().catch(() => undefined)
    for (const element of this.audioElements) void element.play?.().catch(() => undefined)
    this.handlers.onAudioBlocked?.(!room.canPlaybackAudio)
  }

  async setMuted(muted: boolean): Promise<void> {
    await this.room?.localParticipant.setMicrophoneEnabled(!muted).catch(() => undefined)
  }

  end(): void {
    this.finish()
  }

  private finish(reason?: ErrorKey): void {
    if (this.ended) return
    this.ended = true
    window.clearTimeout(this.joinTimer)
    for (const element of this.audioElements) element.remove()
    this.audioElements = []
    const room = this.room
    this.room = null
    void room?.disconnect()
    this.handlers.onEnded(reason)
  }

  private async requestRoom(): Promise<{ url: string; token: string }> {
    let response: Response
    try {
      response = await fetch('/api/voice/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(this.target.embedToken ? { 'X-Embed-Token': this.target.embedToken } : {}) },
        body: JSON.stringify({ ...this.target.body, language: this.target.language }),
      })
    } catch {
      throw new TalkUnavailableError('unreachable', false)
    }
    if (response.status === 401) throw new TalkUnavailableError('sessionExpired', false)
    const code = response.status === 503 ? ((await response.clone().json().catch(() => null)) as { code?: unknown } | null)?.code : null
    // Every conversation slot is taken: try again later (the Talk button stays).
    if (code === 'BUSY') throw new TalkUnavailableError('VOICE_BUSY', false)
    if (!response.ok) throw new TalkUnavailableError('VOICE_UNAVAILABLE', response.status === 503)
    const data = (await response.json().catch(() => null)) as { url?: unknown; token?: unknown } | null
    if (typeof data?.url !== 'string' || typeof data?.token !== 'string') throw new TalkUnavailableError('VOICE_UNAVAILABLE', false)
    return { url: data.url, token: data.token }
  }

  /** The host page's targets to the agent, so asking it to do something on the page works by voice. */
  private async sendPage(force = false): Promise<void> {
    const room = this.room
    if (!room || (!force && Date.now() - this.lastPageSent < PAGE_INTERVAL_MS)) return
    this.lastPageSent = Date.now()
    const page = await this.target.getPage()
    if (!page || this.room !== room) return
    this.page = page
    await room.localParticipant.sendText(JSON.stringify(page), { topic: PAGE_TOPIC }).catch(() => undefined)
  }
}
