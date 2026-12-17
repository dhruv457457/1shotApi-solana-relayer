'use client'
import { useRef, useState } from 'react'
import { OWSProxy } from '@1shotapi/ows-provider'



export function WalletButton() {

    const container = useRef<HTMLDivElement>(null)
  const wallet = useRef<OWSProxy | null>(null)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
const [address, setAddress] = useState<string | null>(null)
const [balances, setBalances] = useState<{ sol: number; usdc: number } | null>(null)
  
  async function openWallet() {
    if (!container.current) return

    setOpening(true)
    setError('')

    try {
      wallet.current ??= await OWSProxy.create(
        container.current,
        'https://wallet.1shotapi.com/',
      )
      wallet.current.showWallet()
      await wallet.current.rpc('switchChain', { chainId: 'solana:devnet' })
const solanaAddress = await wallet.current.solana.getAccountAddress()
setAddress(solanaAddress)

const response = await fetch(
  `/api/wallet-balances?address=${encodeURIComponent(solanaAddress)}`,
)
const data = await response.json()

if (!response.ok) {
  throw new Error(data.error ?? 'Could not load balances')
}

setBalances(data)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not open wallet')
    } finally {
      setOpening(false)
    }
  }


    return (
    <div className="mt-6">
      <button
        type="button"
        onClick={openWallet}
        disabled={opening}
        className="rounded-lg border border-slate-700 px-4 py-2 disabled:opacity-50"
      >
        {opening ? 'Opening wallet…' : 'Open 1Shot Wallet'}
      </button>
      {address && (
  <p className="mt-2 break-all text-sm text-slate-400">
    Solana Devnet · {address}
    {balances && (
  <p className="mt-2 text-sm text-slate-300">
    {balances.sol} SOL · {balances.usdc} USDC
  </p>
)}
  </p>
  
)}
      {error && <p role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
      <div ref={container} />
    </div>
  )
}