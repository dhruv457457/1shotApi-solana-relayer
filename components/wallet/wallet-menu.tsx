import type { WalletMenuProps } from '@/types/type'

export function WalletMenu({ wallet, autoRefill, run, connect }: WalletMenuProps) {
  const { address, balances } = wallet
  return (
    <>
      <p>{address}</p>
      <p>
        {balances?.sol ?? '–'} SOL · {balances?.usdc ?? '–'} USDC
      </p>
      <button className="light" onClick={() => run('Refreshing…', wallet.refresh)}>
        Refresh balances
      </button>
      <button className="light" onClick={connect}>
        Open 1Shot Wallet
      </button>
      <button className="light" onClick={() => run('Disconnecting…', wallet.disconnect)}>
        Disconnect from app
      </button>
      {autoRefill && <p>Disconnecting leaves auto-refill active. Pause it in Agent budget.</p>}
    </>
  )
}
