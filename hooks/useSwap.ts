import { useEffect, useState } from 'react'
import { DEFAULT_MODE } from '@/lib/workshop'
import { type Mode, type Swap } from '@/lib/swap/state'
import type { Strategy } from '@/lib/swap/strategy'
import type { WalletSession, PreparedOrder } from '@/types/type'

const receiptKey = 'refill:devnet:swap-receipt'

type Snapshot = {
  stopped: string[]
  latest: Swap | null
  strategies: Swap[]
  failures: Pick<Swap, 'id' | 'error'>[]
}

async function request<T = Snapshot>(body?: object): Promise<T> {
  const response = await fetch(
    '/api/swap',
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  )
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Could not load swap.')
  return result
}

async function read() {
  const receipt = localStorage.getItem(receiptKey)
  if (!receipt) return request()
  const swap = await request(JSON.parse(receipt))
  localStorage.removeItem(receiptKey)
  return swap
}

export function useSwap(wallet: WalletSession, ready: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const swap = snapshot?.latest
  const strategies = snapshot?.strategies ?? []
  const [mode, setMode] = useState<Mode>(DEFAULT_MODE)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const buyer = wallet.address
  const locked = !!busy || !ready || swap === undefined
  const canQuote =
    !swap ||
    swap.mode !== 'autonomous' ||
    !!swap.budgetId ||
    ['review', 'done', 'revoked'].includes(swap.state)
  const polling = strategies.length > 0
  useEffect(() => {
    if (!ready || busy) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const state = await read()
        if (!cancelled) {
          setSnapshot(state)
          setError('')
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Refresh failed.')
          timer = setTimeout(poll, 5000)
        }
      }
    }
    timer = setTimeout(poll, swap === undefined ? 0 : polling ? 2500 : 10000)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [snapshot, ready, busy, swap, polling])

  async function action(
    name: 'preview' | 'approve' | 'revoke' | 'stop',
    plan?: Strategy,
    targetId = swap?.id,
  ) {
    if (locked) return
    if (
      name === 'approve' &&
      (!swap || swap.state !== 'review' || swap.buyer !== buyer || Date.now() >= swap.expires)
    )
      return setError('This quote expired or the wallet changed. Refresh to review a new minimum.')
    setBusy(
      name === 'preview'
        ? 'Simulating both routes…'
        : name === 'approve' && swap?.budgetId
          ? 'Checking agent budget…'
          : name === 'stop'
            ? 'Stopping…'
            : 'Checking wallet permission…',
    )
    setError('')
    const body = { action: name, swapId: targetId, buyer, plan, mode }
    try {
      if (name === 'preview' || name === 'stop') {
        const result = await request(body)
        setSnapshot(result)
        return result.latest?.id
      }
      const order = await request<PreparedOrder | null>(body)
      if (order) {
        setBusy('Confirm in 1Shot Wallet…')
        const signature = await wallet.sign(order.message, order.signOnly)
        if (order.signOnly) {
          setBusy(swap?.mode === 'standard' ? 'Sending to Solana…' : 'Sending through 1Shot…')
          setSnapshot(await request({ ...body, action: 'submit', id: order.id, signature }))
          return
        }
        localStorage.setItem(
          receiptKey,
          JSON.stringify({ action: 'receipt', swapId: swap?.id, id: order.id, signature }),
        )
      }
      setSnapshot(await read())
    } catch (e) {
      if (name !== 'preview') setSnapshot(await read().catch(() => undefined))
      setError(e instanceof Error ? e.message : 'Swap stopped.')
    } finally {
      setBusy('')
    }
  }

  return {
    swap,
    strategies,
    failures: snapshot?.failures ?? [],
    stopped: snapshot?.stopped ?? [],
    mode,
    setMode,
    busy,
    locked,
    error,
    canQuote,
    action,
    clearError: () => setError(''),
  }
}
