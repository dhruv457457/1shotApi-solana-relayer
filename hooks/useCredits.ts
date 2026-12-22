import { useEffect, useState } from 'react'
import { api, loadCredits, submitWalletOrder } from '@/lib/client'
import { REFILL_THRESHOLD } from '@/lib/config'
import type { Action, Dashboard, Stage, WalletSession } from '@/types/type'

export function useCredits(stage: Stage) {
  const [data, setData] = useState<Dashboard>()
  const [problem, setProblem] = useState('')
  const [recipient, setRecipient] = useState('')
  const merchant = data?.merchant || recipient.trim()

  const needsRefill = stage === 'agent' && data?.active && data.balance <= REFILL_THRESHOLD
  const waiting = Boolean(data?.pending || needsRefill)

  // A new response schedules the next check only while a payment is outstanding.
  useEffect(() => {
    if (data && !waiting && !data.budget) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>

    async function read() {
      try {
        const next = await loadCredits()
        if (cancelled) return
        setData(next)
        setProblem('')
      } catch (error) {
        if (cancelled) return
        setProblem(error instanceof Error ? error.message : 'Unable to load credits.')
        if (waiting) timer = setTimeout(read, 5000)
      }
    }

    if (data) timer = setTimeout(read, waiting ? 3000 : 10000)
    else void read()

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [data, waiting])

  async function spend() {
    setData(await api({ action: 'spend' }))
  }

  async function purchase(kind: Action, wallet: WalletSession) {
    setData(await submitWalletOrder({ kind, buyer: wallet.address, merchant, sign: wallet.sign }))
  }

  async function pause() {
    setData(await api({ action: 'pause' }))
  }

  return { data, setData, merchant, setRecipient, spend, purchase, pause, problem, waiting }
}
