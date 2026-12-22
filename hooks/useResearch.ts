import { useEffect, useState } from 'react'
import { inProgress, type Research } from '@/lib/research/catalog'
import type { PreparedOrder, WalletSession } from '@/types/type'

type Snapshot = {
  chatEnabled: boolean
  aiEnabled: boolean
  run: Research | null
  question: string
  recipient: string
}
const receiptKey = 'refill:research:receipt'

async function request<T = Snapshot>(body?: object): Promise<T> {
  const response = await fetch(
    '/api/research',
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  )
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not load this task.')
  return data
}

async function readTask() {
  const saved = localStorage.getItem(receiptKey)
  if (!saved) return request()
  const data = await request(JSON.parse(saved))
  localStorage.removeItem(receiptKey)
  return data
}

export function useResearch() {
  const [data, setData] = useState<Snapshot>()
  const [problem, setProblem] = useState('')
  const waiting = inProgress(data?.run)

  useEffect(() => {
    if (data && !waiting) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const next = await readTask()
        if (cancelled) return
        setProblem('')
        setData(next)
      } catch (error) {
        if (cancelled) return
        setProblem(error instanceof Error ? error.message : 'Check your connection.')
        timer = setTimeout(read, 5000)
      }
    }
    timer = setTimeout(read, data ? 2000 : 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [data, waiting])

  async function plan(question: string, budget: number) {
    const next = await request({ action: 'plan', question, budget })
    setData(next)
    return next.run?.id ?? ''
  }

  async function authorize(wallet: WalletSession, merchant: string, revoke: boolean) {
    const runId = data?.run?.id
    const order = await request<PreparedOrder | null>({
      action: revoke ? 'revoke' : 'approve',
      runId,
      buyer: wallet.address,
      merchant,
    })
    if (order) {
      const signature = await wallet.sign(order.message)
      const receipt = { action: 'receipt', runId, id: order.id, signature }
      localStorage.setItem(receiptKey, JSON.stringify(receipt))
    }
    try {
      setData(await readTask())
    } catch {
      setData(undefined) // Retry receipt delivery without requesting another signature.
    }
  }

  return { data, waiting, problem, plan, authorize }
}
