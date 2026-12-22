import { ArrowUpRight, History, Plus, RefreshCw, Zap } from 'lucide-react'
import { CREDITS_PER_PACK, CREDIT_PRICE, REFILL_THRESHOLD, formatUsdc } from '@/lib/config'
import type { CreditCardProps } from '@/types/type'

function Coins() {
  return (
    <div className="coins" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <i key={index} />
      ))}
      <span>✦</span>
      <span>✦</span>
      <span>✦</span>
    </div>
  )
}

export function CreditCard(props: CreditCardProps) {
  const { data, stage, busy, open } = props
  const balance = data?.balance

  return (
    <section className="card" aria-label="API credits">
      <div className="card-head">
        <span>
          <Zap size={17} fill="currentColor" /> API credits
        </span>
        <button className="history" onClick={() => open('activity')}>
          <History size={15} /> Activity
        </button>
      </div>
      <div className="amount">
        <div>
          <strong aria-live="polite">{balance ?? '–'}</strong> credits left
        </div>
        <Coins />
      </div>
      <div className="actions">
        <button className="light" onClick={props.onRequest} disabled={busy || !balance}>
          Run API call <ArrowUpRight size={17} />
        </button>
        {stage !== 'credits' && (
          <button className="dark" onClick={() => open('buy')} disabled={busy}>
            <Plus size={17} /> Buy {CREDITS_PER_PACK} credits <span>·</span>{' '}
            {formatUsdc(CREDIT_PRICE)} USDC
          </button>
        )}
      </div>
      {(stage === 'agent' || (stage === 'purchase' && data?.owner)) && (
        <button
          className="auto"
          onClick={() => open('auto')}
          disabled={!data}
          aria-pressed={Boolean(data?.active)}
        >
          <RefreshCw size={17} />
          <span>
            Agent budget · Auto-refill
            <small>
              Buy {CREDITS_PER_PACK} more when you reach {REFILL_THRESHOLD} credits
            </small>
          </span>
          <i className="toggle" />
        </button>
      )}
    </section>
  )
}
