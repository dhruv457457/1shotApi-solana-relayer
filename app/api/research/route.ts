import { session } from '@/lib/session'
import { user } from '@/lib/database'
import { plan } from '@/lib/research/planner'
import { lastGrant, load } from '@/lib/research/store'
import { prepare, submitSignature } from '@/lib/research/permissions'

function snapshot(id: string) {
  const row = load(id, lastGrant(id))
  return Response.json(
    {
      question: row?.question ?? '',
      run: row?.run ?? null,
      aiEnabled: Boolean(process.env.OPENAI_API_KEY),
      chatEnabled: Boolean(process.env.OPENROUTER_API_KEY),
      recipient: process.env.NEXT_PUBLIC_MERCHANT_ADDRESS || user(id)?.merchant || '',
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}

export async function GET() {
  return snapshot(await session())
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin')
    if (
      !origin ||
      new URL(origin).host !== request.headers.get('host') ||
      !request.headers.get('content-type')?.startsWith('application/json')
    ) {
      return Response.json({ error: 'Invalid request origin or format.' }, { status: 403 })
    }
    const id = await session()
    const body = await request.json()
    const grant = lastGrant(id)

    if (body.action === 'plan') {
      if (grant) throw new Error('Revoke the previous allowance before starting a new task.')
      await plan(id, body.question, body.budget)
      return snapshot(id)
    }

    const row = load(id, grant)
    if (!row || row.run.id !== body.runId)
      throw new Error('Task changed. Refresh to see the latest plan.')
    if (body.action === 'receipt') {
      submitSignature(row, body.id, body.signature)
      return snapshot(id)
    }
    if (body.action === 'approve' || body.action === 'revoke') {
      const order = await prepare(row, body.buyer, body.merchant, body.action === 'revoke')
      return Response.json(order)
    }
    throw new Error('Unknown action.')
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Request failed.' },
      { status: 400 },
    )
  }
}
