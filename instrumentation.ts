import { stage } from './lib/workshop'

// Keep the eight-second timer separate from the payment flow in lib/agent.ts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const swaps = await import('./lib/swap/store')
  const { tick } = await import('./lib/swap/agent')
  let watching = false
  setInterval(async () => {
    if (watching) return
    watching = true
    try {
      for (const { session, id } of swaps.jobs()) {
        const row = swaps.read(session, id)
        if (row)
          await tick(row).catch(() => {
            /* A concurrent stop or worker won. */
          })
      }
    } finally {
      watching = false
    }
  }, 8000).unref()

  const { jobs } = await import('./lib/database')
  const { checkRefill } = await import('./lib/agent')

  const { activeRuns, load } = await import('./lib/research/store')
  const { advance } = await import('./lib/research/runner')

  let ticking = false
  setInterval(async () => {
    if (ticking) return
    ticking = true
    try {
      for (const { session, id } of activeRuns()) {
        const row = load(session, id)
        if (row)
          await advance(row).catch(() => {
            /* A newer revision won the lock. */
          })
      }
    } finally {
      ticking = false
    }
  }, 3000).unref()

  let running = false
  setInterval(async () => {
    if (running) return
    running = true
    try {
      for (const job of jobs()) {
        await checkRefill(job.id, stage).catch(() => {
          /* Retry receipt reads on the next tick. */
        })
      }
    } finally {
      running = false
    }
  }, 8000).unref()
}
