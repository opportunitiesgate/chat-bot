'use client'

import { type CSSProperties, FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Check,
  ChevronRight,
  CircleStop,
  Building2,
  FileText,
  Globe,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  Minus,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import { DEFAULT_LOCALE, type ErrorKey, isRtl, type Locale, type Messages, messagesFor } from '@/lib/i18n'
import type { SiteAssistant } from '@/lib/embed-token'
import {
  ChatMessage,
  ChatRequestError,
  OpportunityAiClient,
  createOpeningMessage,
  createOpportunityAiClient,
} from '@/lib/opportunity-ai-client'
import { toHistory } from '@/lib/chat-history'
import {
  type ContactAction,
  type OpportunitySuggestion,
  opportunityPageUrl,
  type SourceKind,
  type SourceReference,
} from '@/lib/opportunity-ai-client'
import type { VoiceConversation, VoicePhase } from '@/lib/voice-conversation'
import type { HostBridge } from '@/lib/host-bridge'
import { track } from '@vercel/analytics'
import { type ActionResult, composeText, failureKey, onlyCompose, type WebsiteAction, type WebsiteActionStep } from '@/lib/website-actions'
import { toAssistantMessage } from '@/lib/rag-response'
import type { RagSource } from '@/lib/rag-sources'
import { type LiveCaptions, updateCaptions } from '@/lib/talk-captions'
import { TalkSession, type TalkState } from '@/lib/talk-session'

export interface OpportunityChatProps {
  opportunityId: string
  socketUrl: string
  opportunityName?: string
  /** Signed by the OpportunitiesGate site for this viewer and opportunity; sent with every request. */
  embedToken?: string
  /** Inside the host page's iframe: the widget fills the iframe, which the host sizes. */
  embedded?: boolean
  /** The state to report to the host: `acting` on phones while an action runs on the page. */
  onPanelStateChange?: (state: HostState) => void
  /** Size of the closed launcher or the minimized pill, so the host can fit the iframe to it. */
  onLauncherResize?: (size: LauncherSize) => void
  /** Opens a suggested opportunity in the host page; returns false when it cannot (no host). */
  onOpenSuggestion?: (suggestion: OpportunitySuggestion) => boolean
  /** Interface language; answers follow each question's own language. */
  locale?: Locale
  /** Replaces "Opportunity Assistant" in the header and buttons. */
  assistantName?: string
  /** Replaces the sparkles icon in the header and the launcher. */
  logoUrl?: string
  /** CSS custom properties overriding the default palette (see lib/embed-options.ts). */
  themeStyle?: CSSProperties
  /** A site-wide assistant (e.g. site) instead of the opportunity one: its own texts and chat route, no voice. */
  siteAssistant?: SiteAssistant
  /** The host page, for website actions: lists its targets and runs signed actions (embedded only). */
  hostBridge?: HostBridge
}

type VoiceState = 'idle' | Exclude<VoicePhase, 'ended'>
const NO_CAPTIONS: LiveCaptions = { user: null, agent: null }
export type PanelState = 'closed' | 'open' | 'minimized'
/** What the host is told: the panel's state, or `acting` (phones: shrunk to a bar while an action runs). */
export type HostState = PanelState | 'acting'
export type LauncherSize = { width: number; height: number }

// Every color comes from the .assistant-theme variables (app/globals.css), so the host can restyle it.
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--assistant-focus)'

export function OpportunityChat({
  opportunityId,
  socketUrl,
  opportunityName,
  embedToken,
  embedded = false,
  onPanelStateChange,
  onLauncherResize,
  onOpenSuggestion,
  locale = DEFAULT_LOCALE,
  assistantName,
  logoUrl,
  themeStyle,
  siteAssistant,
  hostBridge,
}: OpportunityChatProps) {
  const t = messagesFor(locale, siteAssistant)
  // The gateway's voice serves the opportunity assistant only. NEXT_PUBLIC_AI_VOICE_ENABLED=false hides
  // the microphone where the gateway can't serve voice (e.g. the Appwrite Function: no WebSockets).
  // Read at build time, so changing it in Vercel needs a new deployment.
  const voiceEnabled = !siteAssistant && process.env.NEXT_PUBLIC_AI_VOICE_ENABLED !== 'false'
  // Talk mode (streaming voice, LiveKit): hands-free, for every assistant. Off unless
  // NEXT_PUBLIC_VOICE_STREAMING=true (build time); hidden for the session once voice is unavailable.
  const talkConfigured = process.env.NEXT_PUBLIC_VOICE_STREAMING === 'true'
  const name = assistantName || t.assistantName
  const [panelState, setPanelState] = useState<PanelState>('closed')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  // True once the first words of the current answer are on screen (the typing bubble then hides).
  const [hasStreamText, setHasStreamText] = useState(false)
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [voiceSeconds, setVoiceSeconds] = useState(0)
  const [queuePosition, setQueuePosition] = useState<number | null>(null)
  // A tool the RAG server is running for the current voice question (e.g. "web_search").
  const [voiceTool, setVoiceTool] = useState<string | null>(null)
  const [error, setError] = useState<ErrorKey | null>(null)
  const clientRef = useRef<OpportunityAiClient>(
    createOpportunityAiClient(socketUrl, embedToken, locale, siteAssistant ? `/api/assistants/${siteAssistant}/chat` : undefined),
  )
  const voiceRef = useRef<VoiceConversation | null>(null)
  const [talkAvailable, setTalkAvailable] = useState(true)
  const [talkState, setTalkState] = useState<TalkState | 'idle'>('idle')
  const [captions, setCaptions] = useState<LiveCaptions>(NO_CAPTIONS)
  const [userSpeaking, setUserSpeaking] = useState(false)
  const [muted, setMuted] = useState(false)
  // iOS Safari: the assistant's voice waits for a tap (TalkSession.onAudioBlocked).
  const [audioBlocked, setAudioBlocked] = useState(false)
  const talkRef = useRef<TalkSession | null>(null)
  // Final captions already added to the chat (a segment's final caption can arrive more than once).
  const savedSegments = useRef(new Set<string>())
  const talking = talkState !== 'idle'
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Below `sm` the open panel is a full-screen sheet (the host makes the iframe full screen there too).
  const narrow = useMediaQuery('(max-width: 639px)')
  // A phone's screen, whatever the iframe's size: the closed button is then a small round one.
  const phone = usePhoneScreen()
  const sheet = narrow && panelState === 'open'
  const viewport = useVisualViewport(sheet)
  // Actions running on the page while the sheet covers it: the widget shrinks to a bar meanwhile.
  const [acting, setActing] = useState(0)
  const hostState: HostState = panelState === 'open' && acting > 0 ? 'acting' : panelState

  useEffect(() => {
    if (panelState === 'open' && messages.length === 0) setMessages([createOpeningMessage(t.opening)])
  }, [panelState, messages.length, t.opening])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isStreaming])

  useEffect(() => {
    if (voiceState !== 'recording') return
    setVoiceSeconds(0)
    const timer = window.setInterval(() => setVoiceSeconds((seconds) => seconds + 1), 1000)
    return () => window.clearInterval(timer)
  }, [voiceState])

  useEffect(() => () => voiceRef.current?.end(), [])
  useEffect(() => () => talkRef.current?.end(), [])

  useEffect(() => onPanelStateChange?.(hostState), [hostState, onPanelStateChange])

  // Sheet: no page scroll behind it, Escape and the back gesture close it.
  useEffect(() => {
    if (!sheet) return
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    window.history.pushState({ assistantSheet: true }, '')
    const onPopState = () => setPanelState('closed')
    window.addEventListener('popstate', onPopState)
    return () => {
      root.style.overflow = previous
      window.removeEventListener('popstate', onPopState)
      // Closed by a button: drop the entry the sheet added, so back doesn't need two presses.
      if (window.history.state?.assistantSheet) window.history.back()
    }
  }, [sheet])

  useEffect(() => {
    if (panelState !== 'open') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPanelState('closed')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [panelState])

  // A website action starts: on a phone the sheet would hide the page, so it shrinks to the bar,
  // unless the action only writes in the chat (compose), which needs the sheet.
  const onActionStart = useCallback(
    (action: WebsiteAction) => {
      if (narrow && !onlyCompose(action)) setActing((count) => count + 1)
    },
    [narrow],
  )
  const onActionEnd = useCallback(
    (action: WebsiteAction, ok: boolean, shrank: boolean) => {
      if (shrank) setActing((count) => Math.max(0, count - 1))
      const text = ok ? composeText(action) : null
      // compose: the text goes in the input for the visitor to read, edit and send; never sent here.
      if (text !== null) {
        setInput(text)
        window.setTimeout(() => inputRef.current?.focus(), 50)
      }
    },
    [],
  )


  // The launcher's width depends on the language, the name and the logo: report it as it changes.
  const launcherObserver = useRef<ResizeObserver | null>(null)
  const launcherRef = useCallback(
    (element: HTMLElement | null) => {
      launcherObserver.current?.disconnect()
      launcherObserver.current = null
      if (!element || !onLauncherResize) return
      const observer = new ResizeObserver(() => {
        const rect = element.getBoundingClientRect()
        onLauncherResize({ width: Math.ceil(rect.width), height: Math.ceil(rect.height) })
      })
      observer.observe(element)
      launcherObserver.current = observer
    },
    [onLauncherResize],
  )

  function openPanel() {
    setPanelState('open')
    window.setTimeout(() => inputRef.current?.focus(), 100)
  }

  async function sendMessage(message = input) {
    const trimmed = message.trim()
    if (!trimmed || isStreaming || voiceState !== 'idle' || talking) return
    const userMessage: ChatMessage = { id: `user-${Date.now()}`, role: 'user', content: trimmed, createdAt: new Date().toISOString(), source: 'text' }
    setMessages((current) => [...current, userMessage])
    setInput('')
    setError(null)
    setIsStreaming(true)
    setHasStreamText(false)
    // The answer appears in this message as it is written, then becomes the final message.
    const liveId = `assistant-live-${Date.now()}`
    let live = false
    try {
      // The host page's targets, so the assistant can act on the page when asked to (null: no host,
      // or it didn't answer in time; the question then goes on without them).
      const page = hostBridge ? await hostBridge.getTargets() : null
      // `messages` is the conversation before this question (the state update above is not applied yet).
      const answer = await clientRef.current.sendMessageStream(opportunityId, trimmed, toHistory(messages), (textSoFar) => {
        if (!live) {
          live = true
          setHasStreamText(true)
          const draft: ChatMessage = { id: liveId, role: 'assistant', content: textSoFar, createdAt: new Date().toISOString(), source: 'text' }
          setMessages((current) => [...current, draft])
        } else {
          setMessages((current) => current.map((m) => (m.id === liveId ? { ...m, content: textSoFar } : m)))
        }
      }, page)
      // The card shows each step with the target's label, as the page named it when asked.
      if (answer.websiteActions?.length && page) {
        answer.targetLabels = Object.fromEntries(page.targets.map((target) => [target.id, target.label]))
      }
      // The final message has the cleaned text (links filled in), sources and suggestions.
      setMessages((current) => (live ? current.map((m) => (m.id === liveId ? answer : m)) : [...current, answer]))
    } catch (caught) {
      if (live) setMessages((current) => current.filter((m) => m.id !== liveId))
      setError(caught instanceof ChatRequestError ? caught.key : 'generic')
    } finally {
      setIsStreaming(false)
      setHasStreamText(false)
    }
  }

  function openSuggestion(suggestion: OpportunitySuggestion) {
    if (onOpenSuggestion?.(suggestion)) return
    window.open(opportunityPageUrl(locale, suggestion.slug), '_blank', 'noopener,noreferrer')
  }

  // Called by the card when the user presses Send; true once the team has the message.
  async function sendContact(action: ContactAction, draft: { subject: string; message: string }): Promise<boolean> {
    setError(null)
    try {
      await clientRef.current.sendContactMessage(opportunityId, { token: action.token, language: action.language, ...draft })
    } catch (caught) {
      setError(caught instanceof ChatRequestError ? caught.key : 'contactFailed')
      return false
    }
    setMessages((current) => [
      ...current,
      { id: `assistant-contact-${Date.now()}`, role: 'assistant', content: t.contact.sent, createdAt: new Date().toISOString(), source: 'text' },
    ])
    return true
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void sendMessage()
  }

  function addVoiceMessage(
    role: ChatMessage['role'],
    content: string,
    sources?: SourceReference[],
    suggestions?: OpportunitySuggestion[],
    actions?: ContactAction[],
  ) {
    const message: ChatMessage = { id: `${role}-voice-${Date.now()}`, role, content, createdAt: new Date().toISOString(), source: 'voice', sources, suggestions, actions }
    setMessages((current) => [...current, message])
  }

  function startVoice() {
    setError(null)
    setQueuePosition(null)
    const conversation = clientRef.current.createVoiceConversation(opportunityId, {
      onPhase: (phase) => setVoiceState(phase === 'ended' ? 'idle' : phase),
      onQueuePosition: setQueuePosition,
      onTranscript: (text) => addVoiceMessage('user', text),
      onToolStarted: setVoiceTool,
      onAnswer: (text, sources, suggestions, actions) => {
        setVoiceTool(null)
        addVoiceMessage('assistant', text, sources, suggestions, actions)
      },
      onError: setError,
      onEnded: (reason) => {
        setVoiceTool(null)
        voiceRef.current = null
        setQueuePosition(null)
        if (reason) setError(reason)
      },
    })
    voiceRef.current = conversation
    void conversation.start()
  }

  // Talk mode: a hands-free conversation. The visitor's final captions and the assistant's answers
  // (with their sources, suggestions and action cards) become normal chat messages, so the
  // conversation can go on in text afterwards.
  function startTalk() {
    setError(null)
    setCaptions(NO_CAPTIONS)
    setMuted(false)
    savedSegments.current.clear()
    const session: TalkSession = new TalkSession(
      {
        body: siteAssistant ? { assistant: siteAssistant } : { opportunityId },
        embedToken,
        language: locale,
        getPage: () => (hostBridge ? hostBridge.getTargets() : Promise.resolve(null)),
      },
      {
        onState: setTalkState,
        onCaption: (caption) => {
          setCaptions((current) => updateCaptions(current, caption))
          if (caption.speaker === 'user' && caption.final && caption.text && !savedSegments.current.has(caption.segmentId)) {
            savedSegments.current.add(caption.segmentId)
            addVoiceMessage('user', caption.text)
          }
        },
        onMessage: (message) => {
          if (message.type === 'error') return setError('AI_UNAVAILABLE')
          if (message.type !== 'answer') return
          const answer: ChatMessage = {
            ...toAssistantMessage({ ...message.response, sources: message.response.sources as RagSource[] | undefined }),
            source: 'voice',
          }
          // Website action cards show each step with the target's label, as the page named it.
          if (answer.websiteActions?.length && session.page) {
            answer.targetLabels = Object.fromEntries(session.page.targets.map((target) => [target.id, target.label]))
          }
          setMessages((current) => [...current, answer])
        },
        onUserSpeaking: setUserSpeaking,
        onAudioBlocked: setAudioBlocked,
        onEnded: (reason) => {
          talkRef.current = null
          setTalkState('idle')
          setUserSpeaking(false)
          setAudioBlocked(false)
          setCaptions(NO_CAPTIONS)
          if (reason) setError(reason)
          // Not set up, full or unreachable: no Talk button for the rest of the visit.
          if (reason === 'VOICE_UNAVAILABLE') setTalkAvailable(false)
        },
      },
    )
    talkRef.current = session
    void session.start()
  }

  function toggleMute() {
    const next = !muted
    setMuted(next)
    void talkRef.current?.setMuted(next)
  }

  // Click to talk: the mic starts a session and records; the next click sends the question.
  function handleMicClick() {
    const conversation = voiceRef.current
    if (!conversation) return startVoice()
    if (voiceState === 'recording') return conversation.stopRecording()
    if (voiceState === 'ready') return conversation.startRecording()
    if (voiceState === 'speaking') return conversation.stopSpeaking()
    if (voiceState === 'connecting' || voiceState === 'queued') return conversation.end()
  }

  const isVisible = panelState !== 'closed'
  const position = sheet
    ? 'fixed inset-x-0 top-0 z-50 flex flex-col'
    : embedded
      ? 'fixed inset-0 flex flex-col items-end justify-end p-3'
      : 'fixed bottom-5 end-5 z-50 flex flex-col items-end gap-3 sm:bottom-7 sm:end-7'
  // The sheet follows the visual viewport, so the on-screen keyboard never hides the composer.
  const sheetStyle: CSSProperties | undefined = sheet
    ? { height: viewport ? `${viewport.height}px` : '100dvh', transform: viewport?.offsetTop ? `translateY(${viewport.offsetTop}px)` : undefined }
    : undefined
  return (
    <div dir={isRtl(locale) ? 'rtl' : 'ltr'} lang={locale} style={{ ...themeStyle, ...sheetStyle }} className={`assistant-theme ${hostState === 'acting' ? (embedded ? 'fixed inset-0 flex flex-col items-end justify-end p-3' : 'fixed inset-x-3 bottom-3 z-50 flex justify-center') : position}`}>
      {isVisible && panelState === 'open' && (
        <section
          aria-label={name}
          aria-modal={sheet ? true : undefined}
          role={sheet ? 'dialog' : undefined}
          // Hidden, not unmounted, while an action runs: its card keeps waiting for the page's result.
          className={`${hostState === 'acting' ? 'hidden' : 'flex'} ${sheet ? 'h-full w-full' : embedded ? 'h-full w-full rounded-[24px] border border-(--assistant-primary)/15 shadow-[0_24px_70px_rgba(13,29,79,0.2)]' : 'h-[min(700px,calc(100vh-2rem))] w-[min(430px,calc(100vw-2rem))] rounded-[24px] border border-(--assistant-primary)/15 shadow-[0_24px_70px_rgba(13,29,79,0.2)] sm:h-[680px]'} flex-col overflow-hidden bg-(--assistant-background)`}
        >
          <header
            className={`shrink-0 border-b border-(--assistant-primary)/10 bg-(--assistant-primary) text-(--assistant-background) ${sheet ? 'px-4 pb-3' : 'px-5 pb-4 pt-5'}`}
            style={sheet ? { paddingTop: 'max(0.75rem, env(safe-area-inset-top))', paddingInline: 'max(1rem, env(safe-area-inset-left)) max(1rem, env(safe-area-inset-right))' } : undefined}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Logo logoUrl={logoUrl} className="size-10 rounded-2xl" iconClassName="size-5" />
                <div className="min-w-0">
                  <h2 className="truncate font-semibold tracking-[-0.02em]">{name}</h2>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-(--assistant-on-primary-muted)">
                    <span className="size-1.5 rounded-full bg-(--assistant-focus)" /> {t.readyToHelp}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => setPanelState('minimized')} aria-label={t.minimize} className={`rounded-lg ${sheet ? 'p-2.5' : 'p-2'} text-(--assistant-on-primary-muted) transition hover:bg-white/10 hover:text-white ${FOCUS_RING}`}>
                  <Minus className="size-4" />
                </button>
                <button onClick={() => setPanelState('closed')} aria-label={t.close} className={`rounded-lg ${sheet ? 'p-2.5' : 'p-2'} text-(--assistant-on-primary-muted) transition hover:bg-white/10 hover:text-white ${FOCUS_RING}`}>
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <div className={`${sheet ? 'mt-3' : 'mt-4'} flex items-center gap-2 rounded-xl border border-white/10 bg-white/8 px-3 py-2 text-xs text-(--assistant-on-primary-muted)`}>
              <FileText className="size-3.5 shrink-0 text-(--assistant-focus)" />
              <span className="truncate">
                {t.answeringAbout} <strong className="font-medium">{t.thisOpportunity}</strong>
              </span>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
            <OpportunityContext t={t} name={opportunityName || t.thisOpportunity} />
            <div className="space-y-5">
  {messages.map((message) => (
                <ChatBubble
                  key={message.id}
                  message={message}
                  t={t}
                  onOpenSuggestion={openSuggestion}
                  onSendContact={sendContact}
                  hostBridge={hostBridge}
                  onActionStart={onActionStart}
                  onActionEnd={onActionEnd}
                  willShrink={narrow}
                />
              ))}
              {isStreaming && !hasStreamText && <StreamingMessage t={t} />}
            </div>
            {messages.length <= 1 && !isStreaming && <SuggestedQuestions t={t} onSelect={(question) => void sendMessage(question)} />}
            {error && <ErrorMessage t={t} message={t.errors[error]} onRetry={() => setError(null)} />}
            <div ref={messagesEndRef} />
          </div>

          {talking && (
            <TalkStatus t={t} state={talkState as TalkState} captions={captions} userSpeaking={userSpeaking} muted={muted} onMute={toggleMute} onEnd={() => talkRef.current?.end()} audioBlocked={audioBlocked} onStartAudio={() => void talkRef.current?.startAudio()} />
          )}
          {voiceState !== 'idle' && <VoiceStatus t={t} state={voiceState} seconds={voiceSeconds} queuePosition={queuePosition} tool={voiceTool} onAction={handleMicClick} onEnd={() => voiceRef.current?.end()} />}
          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-t border-(--assistant-primary)/10 bg-(--assistant-background) p-3 sm:p-4"
            style={sheet ? { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' } : undefined}
          >
            <div className="flex items-center gap-2 rounded-2xl border border-(--assistant-primary)/15 bg-white px-2 py-2 shadow-sm focus-within:border-(--assistant-primary)/40 focus-within:ring-2 focus-within:ring-(--assistant-focus)/40">
              <input
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                disabled={voiceState !== 'idle' || isStreaming || talking}
                placeholder={t.inputPlaceholder}
                aria-label={t.askQuestion}
                dir="auto"
                className="min-w-0 flex-1 bg-transparent px-2 text-base text-(--assistant-text) sm:text-sm outline-none placeholder:text-(--assistant-muted)"
              />
              {talkConfigured && talkAvailable && !talking && voiceState === 'idle' && (
                <button
                  type="button"
                  onClick={startTalk}
                  disabled={isStreaming}
                  aria-label={t.talk.start}
                  title={t.talk.start}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-(--assistant-primary) transition hover:bg-(--assistant-surface) disabled:opacity-40 ${FOCUS_RING}`}
                >
                  <AudioLines className="size-4" />
                </button>
              )}
              {voiceEnabled && !talking && (
                <button
                  type="button"
                  onClick={handleMicClick}
                  disabled={voiceState === 'processing' || isStreaming}
                  aria-label={voiceState === 'recording' ? t.sendVoiceQuestion : t.askByVoice}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-xl transition ${FOCUS_RING} ${voiceState === 'recording' ? 'bg-(--assistant-accent) text-white' : 'text-(--assistant-primary) hover:bg-(--assistant-surface)'}`}
                >
                  <Mic className="size-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={!input.trim() || isStreaming || voiceState !== 'idle' || talking}
                aria-label={t.sendQuestion}
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-(--assistant-accent) text-white transition hover:bg-(--assistant-accent-hover) disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--assistant-accent) focus-visible:ring-offset-2"
              >
                <ArrowUp className="size-4" />
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] text-(--assistant-muted)">{t.footer}</p>
          </form>
        </section>
      )}
      {hostState === 'acting' && (
        <div ref={launcherRef} role="status" className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-(--assistant-primary) py-2 ps-4 pe-2 text-sm font-medium text-white shadow-lg">
          <Loader2 className="size-4 animate-spin text-(--assistant-focus)" />
          <span className="max-w-[14rem] truncate">{t.websiteAction.acting}</span>
          <button type="button" onClick={() => hostBridge?.stop()} className={`flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 ${FOCUS_RING}`}>
            <Square className="size-3" />
            {t.websiteAction.stop}
          </button>
        </div>
      )}
      {isVisible && panelState === 'minimized' && (
        <button ref={launcherRef} onClick={() => setPanelState('open')} className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-(--assistant-primary) px-4 py-3 text-sm font-medium text-white shadow-lg transition hover:bg-(--assistant-primary-hover) ${FOCUS_RING}`}>
          <Logo logoUrl={logoUrl} className="size-5 rounded-md" iconClassName="size-3" />
          <span className="max-w-[12rem] truncate">{name}</span>
          <Plus className="size-4" />
        </button>
      )}
      {panelState === 'closed' && (
        <button
          ref={launcherRef}
          onClick={openPanel}
          aria-label={t.open(name)}
          className={`group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-(--assistant-primary) ${phone ? 'p-2.5' : 'px-4 py-3'} text-sm font-semibold text-white shadow-[0_10px_30px_rgba(22,70,66,0.25)] transition hover:-translate-y-0.5 hover:bg-(--assistant-primary-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--assistant-focus) focus-visible:ring-offset-2`}
        >
          <Logo logoUrl={logoUrl} className="size-7 rounded-full" iconClassName="size-3.5" />
          {!phone && t.askAi}
          {!phone && <ChevronRight className="size-4 text-(--assistant-focus) transition group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />}
        </button>
      )}
    </div>
  )
}

/** The host's logo when given (and loadable), otherwise the sparkles badge. */
function Logo({ logoUrl, className, iconClassName }: { logoUrl?: string; className: string; iconClassName: string }) {
  const [failed, setFailed] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  // A server-rendered image can fail before hydration, when onError is not attached yet.
  useEffect(() => {
    const element = image.current
    if (element?.complete && element.naturalWidth === 0) setFailed(true)
  }, [logoUrl])
  if (logoUrl && !failed) {
    // eslint-disable-next-line @next/next/no-img-element -- any https origin, chosen by the host page
    return <img ref={image} src={logoUrl} alt="" onError={() => setFailed(true)} className={`${className} shrink-0 bg-white object-contain p-1`} />
  }
  return (
    <span className={`${className} flex shrink-0 items-center justify-center bg-(--assistant-accent) text-white`}>
      <Sparkles className={iconClassName} />
    </span>
  )
}

function OpportunityContext({ t, name }: { t: Messages; name: string }) {
  return (
    <div className="mb-6 rounded-2xl border border-(--assistant-primary)/10 bg-(--assistant-surface) p-3.5">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-white text-(--assistant-primary)"><BookOpen className="size-4" /></div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-(--assistant-muted)">{t.currentOpportunity}</p>
          <p dir="auto" className="mt-1 text-sm font-semibold leading-snug text-(--assistant-primary)">{name}</p>
        </div>
        <Check className="ms-auto mt-1 size-4 shrink-0 text-(--assistant-accent)" />
      </div>
    </div>
  )
}

function SuggestedQuestions({ t, onSelect }: { t: Messages; onSelect: (question: string) => void }) {
  return (
    <div className="mt-6">
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-(--assistant-primary)"><HelpCircle className="size-3.5" /> {t.exploreOpportunity}</div>
      <div className="grid gap-2">
        {t.suggestions.map((question) => (
          <button key={question} onClick={() => onSelect(question)} className={`flex w-full items-center justify-between rounded-xl border border-(--assistant-primary)/10 bg-white px-3 py-2.5 text-start text-xs text-(--assistant-text) transition hover:border-(--assistant-focus) hover:bg-(--assistant-surface) ${FOCUS_RING}`}>
            <span>{question}</span>
            <ChevronRight className="size-3.5 shrink-0 text-(--assistant-accent) rtl:rotate-180" />
          </button>
        ))}
      </div>
    </div>
  )
}

function ChatBubble({
  message,
  t,
  onOpenSuggestion,
  onSendContact,
  hostBridge,
  onActionStart,
  onActionEnd,
  willShrink,
}: {
  message: ChatMessage
  t: Messages
  onOpenSuggestion: (suggestion: OpportunitySuggestion) => void
  onSendContact: (action: ContactAction, draft: { subject: string; message: string }) => Promise<boolean>
  hostBridge?: HostBridge
} & ActionHooks) {
  const isAssistant = message.role === 'assistant'
  return (
    <div className={`flex gap-2.5 ${isAssistant ? '' : 'justify-end'}`}>
      {isAssistant && <div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--assistant-primary) text-(--assistant-focus)"><Sparkles className="size-3.5" /></div>}
      <div className={`max-w-[86%] ${isAssistant ? '' : 'items-end'}`}>
        <div className={`rounded-2xl px-3.5 py-3 text-sm leading-relaxed ${message.intent === 'unclear' ? 'italic ' : ''}${isAssistant ? 'rounded-ss-md border border-(--assistant-primary)/10 bg-white text-(--assistant-text)' : 'rounded-se-md bg-(--assistant-primary) text-white'}`}>
          <FormattedContent content={message.content} />
        </div>
        {message.sources && message.sources.length > 0 && <SourceReferences t={t} sources={message.sources} />}
        {message.suggestions && message.suggestions.length > 0 && (
          <SuggestionCards t={t} suggestions={message.suggestions} onOpen={onOpenSuggestion} />
        )}
        {message.actions?.map((action) => <ContactActionCard key={action.id} t={t} action={action} onSend={onSendContact} />)}
        {message.websiteActions?.map((action) => (
          <WebsiteActionCard
            key={action.id}
            t={t}
            action={action}
            labels={message.targetLabels ?? {}}
            hostBridge={hostBridge}
            onActionStart={onActionStart}
            onActionEnd={onActionEnd}
            willShrink={willShrink}
          />
        ))}
      </div>
    </div>
  )
}

// dir="auto": an answer may be in another language (and direction) than the interface.
function FormattedContent({ content }: { content: string }) {
  return (
    <div className="space-y-2">
      {content.split('\n').map((line, index) => (
        <p key={`${line}-${index}`} dir="auto">
          {line.split(/(\*\*.*?\*\*)/g).map((part, partIndex) =>
            part.startsWith('**') ? (
              <strong key={partIndex}>{part.slice(2, -2)}</strong>
            ) : part.startsWith('- ') ? (
              <span key={partIndex} className="block ps-3 before:me-2 before:content-['•']">{part.slice(2)}</span>
            ) : (
              <span key={partIndex}>{part}</span>
            ),
          )}
        </p>
      ))}
    </div>
  )
}

function SourceReferences({ t, sources }: { t: Messages; sources: SourceReference[] }) {
  return (
    <div className="mt-2 rounded-xl border border-(--assistant-primary)/10 bg-(--assistant-surface)/70 p-2.5">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-(--assistant-muted)">{t.sources}</p>
      <div className="space-y-1.5">
        {sources.map((source) => (
          <a key={source.id} href={source.url ?? '#'} target={source.url ? '_blank' : undefined} rel="noreferrer" className="flex items-center gap-2 text-xs text-(--assistant-primary) hover:underline">
            <SourceIcon kind={source.kind} />
            <span dir="auto">
              {source.title}
              {source.section && <span className="text-(--assistant-muted)"> · {source.section}</span>}
              {source.kind && <span className="text-(--assistant-muted)"> · {sourceLabel(t, source.kind)}</span>}
            </span>
          </a>
        ))}
      </div>
    </div>
  )
}

const MAX_CONTACT_SUBJECT = 150
const MAX_CONTACT_MESSAGE = 3000

// A message to the team drafted by the RAG server. The user can edit it; nothing is sent until they
// press Send (a button, never a spoken "yes"). The sender is their signed-in account.
function ContactActionCard({
  t,
  action,
  onSend,
}: {
  t: Messages
  action: ContactAction
  onSend: (action: ContactAction, draft: { subject: string; message: string }) => Promise<boolean>
}) {
  const [subject, setSubject] = useState(action.subject)
  const [message, setMessage] = useState(action.message)
  const [status, setStatus] = useState<'draft' | 'sending' | 'sent' | 'cancelled'>('draft')
  const editable = status === 'draft'
  const canSend = editable && subject.trim() !== '' && message.trim() !== ''

  async function send() {
    if (!canSend) return
    setStatus('sending')
    setStatus((await onSend(action, { subject: subject.trim(), message: message.trim() })) ? 'sent' : 'draft')
  }

  const field = `w-full rounded-lg border border-(--assistant-primary)/15 bg-white px-2.5 py-2 text-xs text-(--assistant-text) outline-none focus:border-(--assistant-primary)/40 disabled:opacity-70 ${FOCUS_RING}`
  return (
    <div className="mt-2 space-y-2 rounded-xl border border-(--assistant-primary)/10 bg-(--assistant-surface)/70 p-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-(--assistant-muted)">{action.label}</p>
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-(--assistant-muted)">{t.contact.subject}</span>
        <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={MAX_CONTACT_SUBJECT} disabled={!editable} dir="auto" className={field} />
      </label>
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-(--assistant-muted)">{t.contact.message}</span>
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={MAX_CONTACT_MESSAGE} rows={5} disabled={!editable} dir="auto" className={`${field} resize-y`} />
      </label>
      {status === 'cancelled' ? (
        <p className="text-xs text-(--assistant-muted)">{t.contact.cancelled}</p>
      ) : status === 'sent' ? (
        <p className="flex items-center gap-1.5 text-xs font-medium text-(--assistant-primary)"><Check className="size-3.5" />{t.contact.sent}</p>
      ) : (
        <>
          <p className="text-[11px] text-(--assistant-muted)">{t.contact.note}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStatus('cancelled')} disabled={status === 'sending'} className={`rounded-lg px-3 py-1.5 text-xs font-medium text-(--assistant-primary) transition hover:bg-white disabled:opacity-40 ${FOCUS_RING}`}>
              {t.contact.cancel}
            </button>
            <button type="button" onClick={() => void send()} disabled={!canSend} className={`flex items-center gap-1.5 rounded-lg bg-(--assistant-accent) px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-(--assistant-accent-hover) disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}>
              {status === 'sending' ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5 rtl:-scale-x-100" />}
              {status === 'sending' ? t.contact.sending : t.contact.send}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Steps on the host page, planned and signed by the AI server. Safe ones run as soon as the card
// appears; the others wait for Do it (a button, never a spoken "yes"). The widget only passes the
// signed token to the page, which checks it and runs the steps inside it.
function WebsiteActionCard({
  t,
  action,
  labels,
  hostBridge,
  onActionStart,
  onActionEnd,
  willShrink,
}: {
  t: Messages
  action: WebsiteAction
  labels: Record<string, string>
  hostBridge?: HostBridge
} & ActionHooks) {
  const [status, setStatus] = useState<'confirm' | 'running' | 'done' | 'failed' | 'cancelled'>(
    action.confirm === 'none' ? 'running' : 'confirm',
  )
  const [failure, setFailure] = useState<string | null>(null)
  const started = useRef(false)
  const stopping = useRef(false)

  const run = useCallback(
    async (confirmed: boolean) => {
      if (started.current) return
      started.current = true
      setStatus('running')
      const shrank = willShrink && !onlyCompose(action)
      onActionStart(action)
      const result: ActionResult | null = hostBridge ? await hostBridge.run(action.token, confirmed) : null
      onActionEnd(action, result?.ok === true, shrank)
      const outcome = result?.ok ? 'done' : stopping.current ? 'stopped' : failureKey(result)
      countOutcome(action, outcome)
      if (result?.ok) {
        setStatus('done')
      } else {
        setStatus('failed')
        setFailure(t.websiteAction.failures[outcome as Exclude<typeof outcome, 'done'>])
      }
    },
    // The hooks are read when the run starts; a later change must not start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [action.token, hostBridge, t],
  )

  // Safe actions run straight away (once, even if React mounts the card twice in development).
  useEffect(() => {
    if (action.confirm === 'none') void run(false)
  }, [action.confirm, run])

  function stop() {
    stopping.current = true
    hostBridge?.stop()
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-(--assistant-primary)/10 bg-(--assistant-surface)/70 p-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-(--assistant-muted)" dir="auto">{action.label}</p>
      <ol className="space-y-1 text-xs text-(--assistant-text)">
        {action.steps.map((step, index) => (
          <li key={index} className="flex gap-1.5" dir="auto">
            <span className="text-(--assistant-muted)">{index + 1}.</span>
            <span>{describeStep(t, step, labels)}</span>
          </li>
        ))}
      </ol>
      {status === 'confirm' && (
        <>
          <p className="text-[11px] text-(--assistant-muted)">{t.websiteAction.note}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                countOutcome(action, 'cancelled')
                setStatus('cancelled')
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium text-(--assistant-primary) transition hover:bg-white ${FOCUS_RING}`}
            >
              {t.websiteAction.cancel}
            </button>
            <button type="button" onClick={() => void run(true)} className={`flex items-center gap-1.5 rounded-lg bg-(--assistant-accent) px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-(--assistant-accent-hover) ${FOCUS_RING}`}>
              <Check className="size-3.5" />
              {t.websiteAction.doIt}
            </button>
          </div>
        </>
      )}
      {status === 'running' && (
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs text-(--assistant-muted)"><Loader2 className="size-3.5 animate-spin" />{t.websiteAction.running}</p>
          <button type="button" onClick={stop} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-(--assistant-primary) transition hover:bg-white ${FOCUS_RING}`}>
            <Square className="size-3" />
            {t.websiteAction.stop}
          </button>
        </div>
      )}
      {status === 'done' && <p className="flex items-center gap-1.5 text-xs font-medium text-(--assistant-primary)"><Check className="size-3.5" />{t.websiteAction.done}</p>}
      {status === 'failed' && <p className="text-xs text-(--assistant-muted)">{failure}</p>}
      {status === 'cancelled' && <p className="text-xs text-(--assistant-muted)">{t.websiteAction.cancelled}</p>}
    </div>
  )
}

/**
 * One analytics event per action outcome (Vercel Analytics custom events): how many actions are
 * done, cancelled, stopped or refused and why, with their confirmation level and step count. Never
 * the visitor's words, the steps' values or targets.
 */
function countOutcome(action: WebsiteAction, outcome: string) {
  track('website_action', { outcome, confirm: action.confirm, steps: action.steps.length })
}

/** A target the current page didn't name (e.g. on a page the action opens): "contact.name" → "name". */
function readableId(id: string): string {
  return (id.split('.').pop() ?? id).replace(/[-_]+/g, ' ')
}

/** "Choose Country: DE", with the target's label from the page (a readable id when it didn't name it). */
function describeStep(t: Messages, step: WebsiteActionStep, labels: Record<string, string>): string {
  const ops = t.websiteAction.ops
  const verb = step.op in ops ? ops[step.op as keyof typeof ops] : step.op
  if (step.op === 'navigate') {
    // e.g. "Open the page: opportunity (erasmus-mundus-2027)", so the visitor sees which one opens.
    const params = step.params ? Object.values(step.params).filter(Boolean).join(', ') : ''
    return `${verb}: ${step.page ?? ''}${params ? ` (${params})` : ''}`
  }
  if (step.op === 'compose') return `${verb}: “${typeof step.value === 'string' ? step.value : ''}”`
  if (step.op === 'scroll') {
    const where = step.target === 'page' || !step.target ? t.websiteAction.page : labels[step.target] || readableId(step.target)
    const direction = typeof step.value === 'string' && step.value in t.websiteAction.scroll ? t.websiteAction.scroll[step.value as keyof Messages['websiteAction']['scroll']] : ''
    return `${verb} ${where} ${direction}`.trim()
  }
  const target = step.target ? labels[step.target] || readableId(step.target) : ''
  const value =
    step.value === undefined ? '' : typeof step.value === 'boolean' ? (step.value ? ' ✓' : ' ✗') : `: “${step.value}”`
  return `${verb} ${target}${value}`.trim()
}

// Built from the RAG server's structured suggestions (real titles and slugs), never from the answer text.
function SuggestionCards({
  t,
  suggestions,
  onOpen,
}: {
  t: Messages
  suggestions: OpportunitySuggestion[]
  onOpen: (suggestion: OpportunitySuggestion) => void
}) {
  return (
    <div className="mt-2 rounded-xl border border-(--assistant-primary)/10 bg-(--assistant-surface)/70 p-2.5">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-(--assistant-muted)">{t.relatedOpportunities}</p>
      <div className="space-y-1.5">
        {suggestions.map((suggestion) => (
          <button
            key={suggestion.opportunityId}
            type="button"
            onClick={() => onOpen(suggestion)}
            className={`flex w-full items-center gap-2 rounded-lg border border-(--assistant-primary)/10 bg-white px-3 py-2 text-start text-xs font-medium text-(--assistant-primary) transition hover:border-(--assistant-accent)/40 ${FOCUS_RING}`}
          >
            <span className="flex-1" dir="auto">{suggestion.title}</span>
            <ArrowUpRight className="size-3.5 shrink-0 text-(--assistant-accent) rtl:-scale-x-100" />
          </button>
        ))}
      </div>
    </div>
  )
}

// Voice status while a gateway tool runs (from the tool.started event).
const TOOL_STATUS: Record<string, (t: Messages) => string> = {
  opportunity_pages: (t) => t.voice.readingPage,
  organisation_lookup: (t) => t.voice.lookingUpOrganization,
  web_search: (t) => t.voice.searchingWeb,
}

function sourceLabel(t: Messages, kind: SourceKind): string {
  if (kind === 'site') return t.siteSource
  return kind === 'page' ? t.pageSource : kind === 'organization' ? t.organizationSource : t.webSource
}

function SourceIcon({ kind }: { kind?: SourceKind }) {
  const className = 'size-3.5 text-(--assistant-accent)'
  if (kind === 'web') return <Globe className={className} />
  if (kind === 'organization' || kind === 'site') return <Building2 className={className} />
  return <FileText className={className} />
}

function StreamingMessage({ t }: { t: Messages }) {
  return (
    <div className="flex gap-2.5">
      <div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--assistant-primary) text-(--assistant-focus)"><Sparkles className="size-3.5" /></div>
      <div className="flex items-center gap-2 rounded-2xl rounded-ss-md border border-(--assistant-primary)/10 bg-white px-4 py-3 text-sm text-(--assistant-muted)">
        <span>{t.thinking}</span>
        <span className="flex gap-0.5">
          <i className="size-1 animate-bounce rounded-full bg-(--assistant-accent) [animation-delay:-0.2s]" />
          <i className="size-1 animate-bounce rounded-full bg-(--assistant-accent) [animation-delay:-0.1s]" />
          <i className="size-1 animate-bounce rounded-full bg-(--assistant-accent)" />
        </span>
      </div>
    </div>
  )
}

function ErrorMessage({ t, message, onRetry }: { t: Messages; message: string; onRetry: () => void }) {
  return (
    <div className="mt-5 rounded-2xl border border-(--assistant-accent)/25 bg-(--assistant-error-surface) p-4">
      <p className="text-sm font-semibold text-(--assistant-primary)">{t.errorTitle}</p>
      <p className="mt-1 text-xs text-(--assistant-muted)">{message}</p>
      <button onClick={onRetry} className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-(--assistant-accent) hover:underline">
        <RotateCcw className="size-3.5" /> {t.tryAgain}
      </button>
    </div>
  )
}

function VoiceStatus({ t, state, seconds, queuePosition, tool, onAction, onEnd }: { t: Messages; state: Exclude<VoiceState, 'idle'>; seconds: number; queuePosition: number | null; tool: string | null; onAction: () => void; onEnd: () => void }) {
  const labels: Record<Exclude<VoiceState, 'idle'>, string> = {
    connecting: t.voice.connecting,
    queued: t.voice.queued(queuePosition),
    ready: t.voice.ready,
    recording: t.voice.recording,
    processing: (tool && TOOL_STATUS[tool]?.(t)) || t.voice.processing,
    speaking: t.voice.speaking,
  }
  const busy = state === 'connecting' || state === 'queued' || state === 'processing'
  const iconButton = `flex size-8 items-center justify-center rounded-lg border border-(--assistant-primary)/15 bg-white text-(--assistant-primary) hover:bg-(--assistant-background) ${FOCUS_RING}`
  return (
    <div className="shrink-0 border-t border-(--assistant-primary)/10 bg-(--assistant-surface) px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-(--assistant-primary)">
          {state === 'recording' && <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--assistant-accent) text-white"><Mic className="size-3.5" /></span>}
          {busy && <Loader2 className="size-4 shrink-0 animate-spin text-(--assistant-accent)" />}
          {state === 'speaking' && <Volume2 className="size-4 shrink-0 text-(--assistant-accent)" />}
          {state === 'ready' && <Mic className="size-4 shrink-0 text-(--assistant-accent)" />}
          <span>{labels[state]}</span>
          {state === 'recording' && (
            <span dir="ltr" className="font-mono text-xs text-(--assistant-muted)">
              {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {(state === 'recording' || state === 'speaking') && (
            <button onClick={onAction} aria-label={state === 'recording' ? t.sendVoiceQuestion : t.voice.skip} className={iconButton}>
              {state === 'speaking' ? <Square className="size-3.5 fill-current" /> : <CircleStop className="size-4" />}
            </button>
          )}
          <button onClick={onEnd} aria-label={t.voice.end} className={iconButton}>
            <X className="size-4" />
          </button>
        </div>
      </div>
      {state === 'recording' && (
        <div className="mt-2 flex h-3 items-center justify-center gap-0.5">
          {Array.from({ length: 28 }, (_, index) => <span key={index} className="w-0.5 rounded-full bg-(--assistant-accent)" style={{ height: `${5 + ((index * 7) % 9)}px` }} />)}
        </div>
      )}
    </div>
  )
}

// Talk mode's live view: what the assistant is doing, the latest captions of both sides, mute and end.
function TalkStatus({
  t,
  state,
  captions,
  userSpeaking,
  muted,
  onMute,
  onEnd,
  audioBlocked,
  onStartAudio,
}: {
  t: Messages
  audioBlocked: boolean
  onStartAudio: () => void
  state: TalkState
  captions: LiveCaptions
  userSpeaking: boolean
  muted: boolean
  onMute: () => void
  onEnd: () => void
}) {
  const labels: Record<TalkState, string> = {
    connecting: t.talk.connecting,
    initializing: t.talk.connecting,
    listening: t.talk.listening,
    thinking: t.talk.thinking,
    speaking: t.talk.speaking,
  }
  const iconButton = `flex size-8 items-center justify-center rounded-lg border border-(--assistant-primary)/15 bg-white text-(--assistant-primary) hover:bg-(--assistant-background) ${FOCUS_RING}`
  return (
    <div className="shrink-0 border-t border-(--assistant-primary)/10 bg-(--assistant-surface) px-4 py-3" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-(--assistant-primary)">
          {state === 'speaking' ? (
            <Volume2 className="size-4 shrink-0 animate-pulse text-(--assistant-accent)" />
          ) : state === 'listening' ? (
            <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-white transition ${userSpeaking && !muted ? 'scale-110 bg-(--assistant-accent)' : 'bg-(--assistant-primary)/60'}`}>
              <Mic className="size-3.5" />
            </span>
          ) : (
            <Loader2 className="size-4 shrink-0 animate-spin text-(--assistant-accent)" />
          )}
          <span className="truncate">{labels[state]}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button onClick={onMute} aria-label={muted ? t.talk.unmute : t.talk.mute} aria-pressed={muted} className={iconButton}>
            {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
          </button>
          <button onClick={onEnd} aria-label={t.talk.end} className={iconButton}>
            <X className="size-4" />
          </button>
        </div>
      </div>
      {audioBlocked && (
        <button type="button" onClick={onStartAudio} className={`mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-(--assistant-accent) px-3 py-2 text-xs font-semibold text-white ${FOCUS_RING}`}>
          <Volume2 className="size-4" />
          {t.talk.tapToHear}
        </button>
      )}
      {(captions.agent || captions.user) && (
        <div className="mt-2 space-y-1 text-xs leading-relaxed">
          {captions.agent && captions.agent.text && (
            <p dir="auto" className="line-clamp-2 text-(--assistant-text)">{captions.agent.text}</p>
          )}
          {captions.user && captions.user.text && (
            <p dir="auto" className={`line-clamp-2 ${captions.user.final ? 'text-(--assistant-muted)' : 'italic text-(--assistant-muted)'}`}>
              <span className="font-semibold">{t.talk.you}: </span>
              {captions.user.text}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

interface ActionHooks {
  /** A website action starts running on the page. */
  onActionStart: (action: WebsiteAction) => void
  /** It ended; `shrank`: the widget shrank to the bar for it (willShrink when it started). */
  onActionEnd: (action: WebsiteAction, ok: boolean, shrank: boolean) => void
  /** The widget shrinks to the bar while a (non-compose) action runs (phones). */
  willShrink: boolean
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}

/** A phone-sized screen (the device's, not the iframe's: the closed iframe is always small). */
function usePhoneScreen(): boolean {
  const [phone, setPhone] = useState(false)
  useEffect(() => setPhone(Math.min(window.screen.width, window.screen.height) < 640), [])
  return phone
}

/** The visual viewport's height and offset while `active` (it shrinks when the keyboard opens). */
function useVisualViewport(active: boolean): { height: number; offsetTop: number } | null {
  const [size, setSize] = useState<{ height: number; offsetTop: number } | null>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!active || !viewport) return setSize(null)
    const update = () => setSize({ height: Math.round(viewport.height), offsetTop: Math.round(viewport.offsetTop) })
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [active])
  return size
}
