import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { createWallet, getDevnetAddress, signAndSend, signSwap } from '@/lib/1shot/wallet'
import type { Balances, WalletProxy } from '@/types/type'

const rememberWallet = 'refill:devnet:connected'

export function useWallet(container: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const wallet = useRef<WalletProxy | null>(null)
  const refreshId = useRef(0)
  const [address, setAddress] = useState('')
  const [balances, setBalances] = useState<Balances | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState('')

  async function refresh(owner = address) {
    const proxy = wallet.current
    if (!owner || !proxy) return
    const request = ++refreshId.current
    try {
      const response = await fetch('/api/wallet-balances?address=' + owner, { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const next: Balances = await response.json()
      if (wallet.current !== proxy || request !== refreshId.current) return
      setBalances(next)
      setError('')
    } catch {
      if (wallet.current === proxy && request === refreshId.current) {
        setBalances(null)
        setError('Could not load balances. Refresh in the wallet menu.')
      }
    }
  }

  async function connect(show = true) {
    const host = container.current
    if (!host) return
    setError('')

    const proxy = wallet.current ?? (await createWallet(host))
    if (container.current !== host) return proxy.destroy()
    wallet.current = proxy
    if (show) proxy.showWallet()

    const owner = await getDevnetAddress(proxy)
    if (wallet.current !== proxy) return
    sessionStorage.setItem(rememberWallet, 'yes')
    setAddress(owner)
    setBalances(null)
    await refresh(owner)
  }

  function disconnect() {
    release()
    sessionStorage.removeItem(rememberWallet)
    setAddress('')
    setBalances(null)
    setError('')
  }

  async function sign(message: string, signOnly = false) {
    const proxy = wallet.current
    if (!proxy) throw new Error('Connect your 1Shot Wallet first.')
    if ((await getDevnetAddress(proxy)) !== address || wallet.current !== proxy) {
      disconnect()
      throw new Error('Wallet changed. Please reconnect.')
    }
    return signOnly ? signSwap(proxy, message) : signAndSend(proxy, message)
  }

  function release() {
    wallet.current?.destroy()
    wallet.current = null
  }

  const restore = useEffectEvent(async (host: HTMLDivElement) => {
    setRestoring(true)
    try {
      await connect(false)
    } catch {
      if (container.current !== host) return
      disconnect()
      setError('Wallet session expired. Connect again to unlock it.')
    } finally {
      setRestoring(false)
    }
  })

  useEffect(() => {
    // Cancel the first mount when React replays effects in development.
    const timer = setTimeout(() => {
      if (enabled && container.current && sessionStorage.getItem(rememberWallet))
        void restore(container.current)
    }, 0)
    return () => {
      clearTimeout(timer)
      release()
    }
  }, [container, enabled])

  return {
    address,
    balances,
    connect,
    sign,
    refresh,
    disconnect,
    restoring,
    error,
    dismiss: () => setError(''),
  }
}
