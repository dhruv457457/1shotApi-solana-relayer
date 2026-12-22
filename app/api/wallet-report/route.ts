import { isAddress } from '@solana/kit'
import { session } from '@/lib/session'
import { report } from '@/lib/insights/activity'
import { ask } from '@/lib/insights/explain'

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (
    !origin ||
    new URL(origin).host !== request.headers.get('host') ||
    !request.headers.get('content-type')?.startsWith('application/json')
  ) {
    return Response.json({ error: 'Invalid request.' }, { status: 403 })
  }
  try {
    const { owner, action, question } = await request.json()
    if (typeof owner !== 'string' || !isAddress(owner) || !['read', 'explain'].includes(action))
      throw new Error('Connect a Solana wallet first.')
    const data = await report(owner)
    if (action === 'explain') data.answer = await ask(await session(), owner, question, data)
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to load receipts.'
    return Response.json({ error: message }, { status: 400 })
  }
}
