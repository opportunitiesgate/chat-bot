// Talk mode (streaming voice) without LiveKit: live captions and the agent's messages, so
// node --test can check them (tests/talk-captions.test.mjs). Relative imports only, for the same reason.

/** Who said a caption: the visitor (their microphone) or the assistant (its speech). */
export type Speaker = 'user' | 'agent'

export interface Caption {
  /** LiveKit's segment id: interim captions of one utterance share it. */
  segmentId: string
  speaker: Speaker
  text: string
  /** The utterance is complete; interim captions of the same segment are replaced until then. */
  final: boolean
}

// Attributes LiveKit Agents puts on each caption stream (topic lk.transcription).
export const TRANSCRIPTION_TOPIC = 'lk.transcription'
const SEGMENT_ID = 'lk.segment_id'
const FINAL = 'lk.transcription_final'

/**
 * A caption from one text stream: its text so far and attributes. The visitor's captions are sent
 * by the agent on the visitor's behalf (sender = the visitor's identity); the agent's are its own.
 */
export function toCaption(
  streamId: string,
  attributes: Record<string, string> | undefined,
  sender: string,
  localIdentity: string,
  text: string,
): Caption {
  return {
    segmentId: attributes?.[SEGMENT_ID] || streamId,
    speaker: sender === localIdentity ? 'user' : 'agent',
    text: text.trim(),
    final: attributes?.[FINAL] === 'true',
  }
}

/** The latest caption of each speaker, for the live view. */
export interface LiveCaptions {
  user: Caption | null
  agent: Caption | null
}

export function updateCaptions(current: LiveCaptions, caption: Caption): LiveCaptions {
  return caption.speaker === 'user' ? { ...current, user: caption } : { ...current, agent: caption }
}

// The agent's messages to the widget (voice-agent, topic og.answer): the answer's details, or a failure.
export const ANSWER_TOPIC = 'og.answer'
// The widget's page context for the agent (website actions by voice), topic og.page.
export const PAGE_TOPIC = 'og.page'

export type AgentMessage =
  | { type: 'answer'; response: { answer: string; sources?: unknown[]; suggestions?: unknown; actions?: unknown } }
  | { type: 'error'; detail: 'voice_unavailable' | 'unavailable' }
  /** The agent ends the conversation itself (time limit, nobody talking): its leaving isn't a failure. */
  | { type: 'end'; reason: 'time_limit' | 'idle' | 'other' }

export function parseAgentMessage(text: string): AgentMessage | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const message = data as Record<string, unknown>
  if (message.type === 'end') {
    return { type: 'end', reason: message.reason === 'time_limit' || message.reason === 'idle' ? message.reason : 'other' }
  }
  if (message.type === 'error') {
    return { type: 'error', detail: message.detail === 'voice_unavailable' ? 'voice_unavailable' : 'unavailable' }
  }
  if (message.type !== 'answer' || typeof message.answer !== 'string' || !message.answer.trim()) return null
  if (message.sources !== undefined && !Array.isArray(message.sources)) return null
  const { answer, sources, suggestions, actions } = message
  return { type: 'answer', response: { answer, sources: sources as unknown[] | undefined, suggestions, actions } }
}

/** The assistant's state, from its participant attribute lk.agent.state. */
export type AgentState = 'initializing' | 'listening' | 'thinking' | 'speaking'

export function agentState(attributes: Record<string, string> | undefined): AgentState | null {
  const state = attributes?.['lk.agent.state']
  return state === 'initializing' || state === 'listening' || state === 'thinking' || state === 'speaking' ? state : null
}
