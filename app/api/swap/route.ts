import { session } from '@/lib/session'
import { prepare, preview, register, stop } from '@/lib/swap/agent'
import { submitManual } from '@/lib/swap/manual'
import { read, snapshot } from '@/lib/swap/store'

export async function GET() {
  return Response.json(snapshot(await session()), {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (
    !origin ||
    new URL(origin).host !== request.headers.get('host') ||
    !request.headers.get('content-type')?.startsWith('application/json')
  )
    return Response.json({ error: 'Invalid origin.' }, { status: 403 })
  try {
    const id = await session()
    const body = await request.json()
    if (body.action === 'preview') {
      await preview(id, body.buyer, body.plan, body.mode)
      return Response.json(snapshot(id))
    }
    if (typeof body.swapId !== 'string') throw new Error('Select a swap.')
    const row = read(id, body.swapId)
    if (!row || body.swapId !== row.swap.id) throw new Error('Swap changed. Reload the page.')
    switch (body.action) {
      case 'approve':
      case 'revoke':
        if (row.swap.buyer !== body.buyer) throw new Error('Reconnect the original wallet.')
        return Response.json(await prepare(row, body.action === 'revoke'))
      case 'submit':
        if (row.swap.buyer !== body.buyer || typeof body.id !== 'string')
          throw new Error('Check the selected wallet.')
        await submitManual(row, body.id, body.signature)
        break
      case 'receipt':
        register(row, body.id, body.signature)
        break
      case 'stop':
        stop(row)
        break
      default:
        throw new Error('Unknown action.')
    }
    return Response.json(snapshot(id))
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Swap unavailable.' },
      { status: 400 },
    )
  }
}
