import Link from 'next/link'
import { useEffect, useState, useEffectEvent } from 'react'
import { loadCredits } from '@/lib/client'
import type { WalletSession, Dashboard } from '@/types/type'

type Props = {
  wallet: WalletSession
  revision: string
  ready: boolean
  confirming: boolean
  onCredits: (account: Dashboard | null) => void
  credits: number | null
}

export function WalletOverview({ wallet, ready, revision, onCredits, credits, confirming }: Props) {
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)
  const { address, balances } = wallet
  const refresh = useEffectEvent(async () => {
    await wallet.refresh()
  })

  // Wait for /api/research to establish the session cookie before reading credits.
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    let pending = false
    async function sync() {
      if (document.hidden || pending) return
      pending = true
      try {
        const data = await loadCredits()
        if (!cancelled) {
          onCredits(data)
          setNotice(
            data.pending
              ? 'Confirming payment'
              : data.active
                ? 'Auto-refill on'
                : data.error
                  ? 'Check credits'
                  : '',
          )
          setStale(false)
        }
      } catch {
        if (!cancelled) {
          setStale(true)
          onCredits(null)
        }
      } finally {
        pending = false
      }
    }
    void sync()
    void refresh()
    const walletTimer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 10000)
    const timer = setInterval(sync, confirming ? 2500 : 10000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      cancelled = true
      clearInterval(timer)
      clearInterval(walletTimer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [address, ready, revision, onCredits, confirming])

  return (
    <div className="wallet-stats" aria-label="Current balances">
      {address && <span title="Solana Devnet balance">{balances?.usdc ?? '—'} USDC</span>}
      <Link
        href="/credits"
        target="_blank"
        rel="noreferrer"
        title="Manage API credits"
        aria-live="polite"
      >
        {stale ? '?' : (credits ?? '—')} {credits === 1 ? 'credit' : 'credits'}
        {notice && !stale && <small className="refill-status">{notice}</small>}
      </Link>
    </div>
  )
}
