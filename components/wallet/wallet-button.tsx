import { Wallet } from 'lucide-react'
import type { WalletButtonProps } from '@/types/type'

export function WalletButton({ wallet, onClick, busy }: WalletButtonProps) {
  const { address, restoring } = wallet
  return (
    <button className="dark connect" disabled={busy || restoring} onClick={onClick}>
      <Wallet size={16} />{' '}
      {restoring
        ? 'Reconnecting…'
        : address
          ? address.slice(0, 4) + '…' + address.slice(-4)
          : 'Connect wallet'}
    </button>
  )
}
