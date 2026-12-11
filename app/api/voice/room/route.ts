import { NextResponse } from 'next/server'
import { embedClaimsFromRequest, siteClaimsFromRequest } from '@/lib/embed-token'
import { createVoiceRoom, liveKitConfig, type VoiceContext, voiceIsFull } from '@/lib/voice-room'

// Streaming voice (opportunitiesgate/rag-getway#39): a LiveKit room for one conversation. The
// visitor proves who they are with the same embed or site token as the chat routes; the browser
// never holds a LiveKit key. Body: { opportunityId } for the opportunity assistant, or
// { assistant: "site" }, plus the interface language.
export async function POST(request: Request) {
  const config = liveKitConfig()
  if (!config) return NextResponse.json({ error: 'Voice conversations are not available.' }, { status: 503 })

  const body = await request.json().catch(() => null)
  const language = typeof body?.language === 'string' && /^[a-z]{2,3}$/.test(body.language) ? body.language : 'en'
  let context: VoiceContext | null = null
  if (typeof body?.opportunityId === 'string' && body.opportunityId) {
    const claims = embedClaimsFromRequest(request, body.opportunityId)
    if (claims) context = { assistant: 'opportunity', opportunityId: claims.opportunityId, userId: claims.userId, language }
  } else if (typeof body?.assistant === 'string') {
    const claims = siteClaimsFromRequest(request, body.assistant)
    if (claims) context = { assistant: 'site', userId: claims.userId, language }
  }
  if (!context) {
    return NextResponse.json({ error: 'This assistant session has expired. Please reload the page.' }, { status: 401 })
  }

  // All conversations taken: say so now (the widget shows "busy" and keeps the Talk button).
  if (await voiceIsFull(config)) {
    return NextResponse.json({ error: 'All voice conversations are busy.', code: 'BUSY' }, { status: 503 })
  }

  try {
    return NextResponse.json(await createVoiceRoom(config, context), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Voice conversations are not available.' }, { status: 503 })
  }
}
