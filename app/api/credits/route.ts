import { clearInactive, resume } from '@/lib/budget'
import { buyWithBudget } from '@/lib/agent'
import { stage } from '@/lib/workshop'
import { session } from '@/lib/session'
import { attachReceipt, dashboard, pause, spendCredit } from '@/lib/database'
import { prepareWalletOrder } from '@/lib/orders'

export async function GET() {
  return Response.json(dashboard(await session()), {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (
    !origin ||
    origin === 'null' ||
    new URL(origin).host !== request.headers.get('host') ||
    !request.headers.get('content-type')?.includes('application/json')
  ) {
    return Response.json({ error: 'Invalid origin.' }, { status: 403 })
  }
  try {
    const id = await session()
    const body = await request.json()

    switch (body.action) {
      case 'spend':
        spendCredit(id)
        break

      case 'clear':
        await clearInactive(id, body.id)
        break
      case 'resume':
        await resume(id, body.id)
        break
      case 'buyFromBudget':
        await buyWithBudget(id, body.id, body.buyer)
        break
      case 'pause':
        pause(id)
        break

      case 'prepare':
        if (stage === 'credits' || (stage === 'purchase' && body.kind === 'approve')) {
          throw new Error('Switch workshop stages to use this action.')
        }
        return Response.json(await prepareWalletOrder(id, body))

      case 'receipt':
        if (!/^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(body.signature))
          throw new Error('Invalid receipt.')
        attachReceipt(id, body.id, body.signature)
        break
      default:
        throw new Error('Unknown action.')
    }
    return Response.json(dashboard(id))
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Request failed.' },
      { status: 400 },
    )
  }
}
