import { useEffect, useState } from 'react'
import { ArrowUpRight, ShieldCheck, Timer, RefreshCw, ArrowRight } from 'lucide-react'
import { sol, type Swap } from '@/lib/swap/state'
import { timing, threshold, totalCost, inputLabel } from '@/lib/swap/strategy'
import { pools } from '@/lib/swap/config'
import type { Budget } from '@/types/type'
import { formatUsdc } from '@/lib/config'

const labels = {
  review: 'Review swap',
  signing: 'Waiting for wallet',
  checking: 'Checking permission',
  watching: 'Watching both pools',
  sending: 'Submitting once',
  confirming: 'Confirming on Devnet',
  done: 'Swap confirmed',
  stopped: 'Stopped',
  failed: 'Swap halted',
  revoking: 'Checking revocation',
  revoked: 'Permission closed',
}

type Props = {
  budget?: Budget
  swap: Swap
  address: string
  disabled: boolean
  connect: () => void
  edit: () => void
  refresh: () => void
  action: (name: 'approve' | 'revoke' | 'stop') => void
}

function time(ms: number) {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function SwapPanel({
  swap,
  budget,
  address,
  disabled,
  connect,
  refresh,
  edit,
  action,
}: Props) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const total = totalCost(swap.plan, swap.fee)
  const blocked =
    !!swap.budgetId &&
    (!budget ||
      budget.id !== swap.budgetId ||
      budget.paused ||
      budget.expires <= now ||
      (swap.state === 'review' && total > BigInt(budget.remaining - budget.scheduled)))
  const review = swap.state === 'review'
  const expired = now >= swap.expires
  const wrongWallet = address !== swap.buyer
  const manual = swap.mode !== 'autonomous'
  const standard = swap.mode === 'standard'
  const needsClose =
    !manual && !swap.budgetId && ['stopped', 'failed', 'signing'].includes(swap.state)
  const receipt = !swap.plan.cycles && swap.signature
  const best = swap.routes[0]
  const delayed = swap.state === 'watching' && swap.notBefore && swap.notBefore > now
  const allowance = formatUsdc(total)

  return (
    <section className="quote glass" aria-label="Swap quote">
      <div className="task-actions quote-heading">
        <strong role="status">
          {blocked && swap.state === 'watching'
            ? 'Check agent budget'
            : delayed
              ? 'Waiting to start'
              : labels[swap.state]}
        </strong>
        {review ? (
          <span className="clock">
            <Timer size={14} />
            {expired ? 'Expired' : countdown(swap.expires - now) + ' left'}
          </span>
        ) : (
          ['watching', 'checking'].includes(swap.state) && (
            <span className="clock">
              {delayed
                ? 'Starts in ' + countdown(swap.notBefore! - now)
                : 'Until ' + time(swap.expires)}
            </span>
          )
        )}
      </div>
      {swap.plan.cycles && (
        <div className="schedule">
          <strong>
            {swap.fills?.length ?? 0} / {swap.plan.cycles} swaps · {swap.plan.interval} min apart
          </strong>
          <small>
            {inputLabel(swap.plan)} USDC each · {allowance} USDC total including relay fees. Amounts
            below are per swap.
          </small>
          {swap.fills?.map((fill, i) => (
            <a
              key={fill.signature}
              target="_blank"
              rel="noreferrer"
              href={'https://explorer.solana.com/tx/' + fill.signature + '?cluster=devnet'}
            >
              Swap {i + 1} · {sol(fill.output)} WSOL ↗
            </a>
          ))}
        </div>
      )}
      <div className="pair">
        {inputLabel(swap.plan)} USDC <ArrowRight size={18} /> {sol(swap.output || best.output)} WSOL
      </div>
      <div className="task-actions stamp">
        <span>
          Raydium · {swap.routes.length} of {pools.length} pools
        </span>
        <span>{swap.output ? 'Received' : 'Quoted ' + time(swap.quotedAt)}</span>
      </div>
      <div className="routes">
        {swap.routes.map((route, i) => (
          <div key={route.pool} className="task-actions">
            <a
              target="_blank"
              rel="noreferrer"
              href={'https://explorer.solana.com/address/' + route.pool + '?cluster=devnet'}
            >
              {route.pool.slice(0, 5)}… <ArrowUpRight size={12} />
            </a>
            {i === 0 && (
              <span className="best">{review && !expired ? 'Best now' : 'Best quote'}</span>
            )}
            <span>{sol(route.output)} WSOL</span>
          </div>
        ))}
      </div>
      <dl>
        <div>
          <dt>Execution</dt>
          <dd className="swap-mode">
            {swap.mode}
            {!manual && ' · ' + timing(swap.plan)}
          </dd>
        </div>
        <div>
          <dt>Condition</dt>
          <dd>{threshold(swap.plan)}</dd>
        </div>
        <div>
          <dt>Minimum received</dt>
          <dd>{sol(swap.minimum)} WSOL</dd>
        </div>
        <div>
          <dt>
            {standard ? 'Network fee' : '1Shot relay fee'}
            {swap.plan.maxFee ? ' · cap ' + formatUsdc(BigInt(swap.plan.maxFee)) : ''}
          </dt>
          <dd>
            {standard
              ? sol(String(swap.networkFee)) + ' SOL'
              : formatUsdc(BigInt(swap.fee)) + ' USDC'}
          </dd>
        </div>
        <div>
          <dt>Total {swap.plan.cycles ? 'for schedule' : ''}</dt>
          <dd>
            {allowance} USDC{standard && ' + ' + sol(String(swap.networkFee)) + ' SOL'}
          </dd>
        </div>
      </dl>
      <details>
        <summary>
          {manual
            ? 'Transaction details'
            : swap.budgetId
              ? 'Plan details'
              : 'Delegated allowance · ' + allowance + ' USDC'}
        </summary>
        <small>Receive in your wrapped SOL account · {swap.target}</small>
        {manual ? (
          <small>You sign this transaction yourself. No spending permission is granted.</small>
        ) : (
          <>
            <small>Delegate · {swap.delegate}</small>
            <small>
              The token program limits total spending. The app enforces the pools, destination,
              minimum and timing. Stopping does not revoke the allowance. Refreshing resets the
              reference price.
            </small>
          </>
        )}
      </details>
      {review &&
        !manual &&
        (swap.budgetId ? (
          <small>
            {blocked
              ? 'Check your agent budget and refresh this quote.'
              : 'This plan uses your existing budget. Stopping it leaves the remaining allowance available.'}
          </small>
        ) : (
          <small>Wallet approval costs extra. Confirm the fee in 1Shot Wallet.</small>
        ))}
      {swap.approval && (
        <a
          href={'https://explorer.solana.com/tx/' + swap.approval + '?cluster=devnet'}
          target="_blank"
          rel="noreferrer"
        >
          Approval <ArrowUpRight size={13} />
        </a>
      )}
      {receipt && (
        <a
          href={'https://explorer.solana.com/tx/' + receipt + '?cluster=devnet'}
          target="_blank"
          rel="noreferrer"
        >
          Swap receipt <ArrowUpRight size={13} />
        </a>
      )}
      {swap.error && <p role="alert">{swap.error}</p>}

      {wrongWallet && address && <small>Reconnect the original wallet to manage this order.</small>}
      <div className="task-actions quote-buttons">
        {!address && (
          <button className="dark" disabled={disabled} onClick={connect}>
            Connect wallet
          </button>
        )}
        {review && (
          <button className="light" disabled={disabled} onClick={edit}>
            Edit swap
          </button>
        )}
        {review && address && (
          <>
            <button className="light" disabled={disabled} onClick={refresh}>
              <RefreshCw size={14} />
              Refresh quote
            </button>
            <button
              className="dark"
              disabled={disabled || wrongWallet || expired || blocked}
              onClick={() => action('approve')}
            >
              <ShieldCheck size={16} />
              {manual ? 'Sign swap' : swap.budgetId ? 'Run with budget' : 'Approve once'}
            </button>
          </>
        )}
        {['watching', 'checking', 'signing'].includes(swap.state) && (
          <button className="light" disabled={disabled} onClick={() => action('stop')}>
            Stop agent
          </button>
        )}
        {needsClose && address && (
          <button
            className="dark"
            disabled={disabled || wrongWallet}
            onClick={() => action('revoke')}
          >
            Check &amp; revoke allowance
          </button>
        )}
      </div>
    </section>
  )
}
