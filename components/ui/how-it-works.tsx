import { CREDITS_PER_PACK, REFILL_THRESHOLD } from '@/lib/config'
import type { CreditDashboardProps } from '@/types/type'

export function HowItWorks({ stage }: CreditDashboardProps) {
  return (
    <>
      <ol>
        <li>
          <b>Run a sample request.</b> Your browser starts with four API credits. Each call costs
          one.
        </li>
        {stage !== 'credits' && (
          <li>
            <b>Refill with USDC.</b> Connect a 1Shot Wallet, buy {CREDITS_PER_PACK} credits and
            choose USDC for the fee in your wallet.
          </li>
        )}
        {stage === 'agent' && (
          <li>
            <b>Automate it.</b> Approve a capped allowance. The server checks every eight seconds
            and refills at {REFILL_THRESHOLD} credits or fewer.
          </li>
        )}
      </ol>
      <p>Use Solana Devnet test tokens. Credits and activity belong to this browser session.</p>
    </>
  )
}
