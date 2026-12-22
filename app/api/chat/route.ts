import { planReads } from '@/lib/insights/execute'
import { session } from '@/lib/session'
import { read } from '@/lib/swap/store'
import { topicFor } from '@/lib/swap/capabilities'
import { advise, safeQuestion } from '@/lib/swap/advisor'

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (
    !origin ||
    new URL(request.url).origin !== origin ||
    !request.headers.get('content-type')?.startsWith('application/json')
  )
    return Response.json({ error: 'Invalid origin or format.' }, { status: 403 })
  try {
    const { question, plan, quoteId, recent, selectReads } = await request.json()
    if (!safeQuestion(question))
      return Response.json(
        { error: 'Use a short prompt without addresses or secrets.' },
        { status: 400 },
      )
    // Only return tool suggestions. The user chooses which lookups to run.
    if (selectReads === true) {
      const calls = await planReads(question, () => {})
      return Response.json({ calls }, { headers: { 'Cache-Control': 'private, no-store' } })
    }
    if (!process.env.OPENROUTER_API_KEY && !topicFor(question))
      return Response.json(
        {
          error:
            'AI chat is offline. Configure OPENROUTER_API_KEY on the server. Swap commands still work.',
        },
        { status: 503 },
      )
    const quote =
      typeof quoteId === 'string' && quoteId ? read(await session(), quoteId)?.swap : undefined
    const advice = await advise(question, plan, quote?.id === quoteId ? quote : undefined, recent)
    return Response.json(advice, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Chat limit reached.')
      return Response.json(
        { error: 'Daily AI limit reached. Chat resets at midnight UTC. Swap commands still work.' },
        { status: 429 },
      )
    return Response.json(
      { error: 'AI chat is unavailable. Send your message again to retry.' },
      { status: 503 },
    )
  }
}
