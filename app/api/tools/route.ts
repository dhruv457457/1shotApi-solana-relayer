import { session } from '@/lib/session'
import { safeQuestion } from '@/lib/swap/advisor'
import { planReads, executeRead } from '@/lib/insights/execute'
import { validateCall, type ToolEvent } from '@/lib/insights/tools'

export async function POST(request: Request) {
  const { headers } = request
  if (
    headers.get('origin') !== new URL(request.url).protocol + '//' + headers.get('host') ||
    !headers.get('content-type')?.includes('application/json')
  )
    return new Response(null, { status: 403 })
  const body = await request.json().catch(() => null)
  if (
    !body ||
    typeof body.owner !== 'string' ||
    body.owner.length > 44 ||
    (body.call
      ? typeof body.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(body.id)
      : !safeQuestion(body.question))
  )
    return new Response(null, { status: 400 })
  const id = await session()
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      const emit = (event: ToolEvent) => {
        if (!request.signal.aborted)
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      const fail = (e: unknown) =>
        emit({ type: 'error', message: e instanceof Error ? e.message : 'Lookup failed.' })
      try {
        const calls = body.call
          ? [validateCall(body.call)]
          : await planReads(body.question, (label) => emit({ type: 'step', label }))
        for (const call of calls) {
          if (request.signal.aborted) break
          try {
            await executeRead(
              id,
              body.owner,
              call,
              body.call ? body.id : undefined,
              emit,
              request.signal,
            )
          } catch (e) {
            fail(e)
          }
        }
      } catch (e) {
        fail(e)
      } finally {
        if (!request.signal.aborted) {
          emit({ type: 'done' })
          controller.close()
        }
      }
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
