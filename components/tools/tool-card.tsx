import { Check, ChevronDown } from 'lucide-react'
import { costOf, labelFor, type Call, type ToolEvent } from '@/lib/insights/tools'
import { Market } from './price-chart'
import { Activity } from './activity'

export type ToolCardData = Extract<ToolEvent, { type: 'result' | 'offer' }>
type Props = {
  data: ToolCardData
  address: string
  connect: () => void
  disabled: boolean
  load: (call: Call, id?: string) => void
  credits: number | null
}

export function Progress({ steps, running }: { steps: string[]; running: boolean }) {
  return (
    <details className="execution">
      <summary>
        <Check size={14} />
        {running
          ? steps.at(-1)
          : steps.length === 1
            ? '1 tool step'
            : steps.length + ' tool steps'}{' '}
        <ChevronDown size={13} />
      </summary>
      <ol>
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    </details>
  )
}

export function ToolCard({ data, address, disabled, connect, load, credits }: Props) {
  if (data.type === 'offer') {
    const { call, id } = data
    const cost = costOf(call)
    const needsWallet = call.name !== 'sol_chart' && !address
    const insufficient = credits !== null && credits < cost
    return (
      <section className="insight glass">
        <div className="data-line">
          <strong>{labelFor(call)}</strong>
          <small>{credits ?? '—'} credits available</small>
        </div>
        <small>
          {call.name === 'wallet_report'
            ? 'Wallet + USDC transactions, net change and verified relay fees. '
            : ''}
          {cost ? 'Refill charges credits for a completed lookup.' : 'Free lookup.'}
        </small>
        <div className="data-line">
          {needsWallet ? (
            <button className="dark" disabled={disabled} onClick={connect}>
              Connect wallet
            </button>
          ) : (
            <button
              className="dark"
              disabled={disabled || insufficient}
              onClick={() => load(call, id)}
            >
              {insufficient
                ? 'Insufficient credits'
                : cost
                  ? 'Run · ' + cost + (cost === 1 ? ' credit' : ' credits')
                  : 'Read balances'}
            </button>
          )}
          <a target="_blank" rel="noreferrer" href="/credits">
            Manage auto-refill ↗
          </a>
        </div>
      </section>
    )
  }
  const { result, cost, balance } = data
  return (
    <section className="insight glass">
      {result.kind === 'chart' ? (
        <Market
          data={result}
          disabled={disabled}
          load={(range) => load({ name: 'sol_chart', range })}
        />
      ) : result.kind === 'activity' ? (
        <Activity
          report={result}
          disabled={disabled}
          load={(days) => load({ name: 'wallet_report', days })}
        />
      ) : (
        <>
          <div className="data-line">
            <strong>Devnet wallet</strong>
            <small>
              {result.owner.slice(0, 5)}…{result.owner.slice(-4)}
            </small>
          </div>
          <div className="metrics">
            {[
              [result.usdc, 'USDC'],
              [result.sol, 'SOL'],
              [result.allowance, 'Delegated USDC'],
            ].map(([value, label]) => (
              <div key={label}>
                <strong>{value}</strong>
                <small>{label}</small>
              </div>
            ))}
          </div>
          {result.delegate && <small>Delegate · {result.delegate}</small>}
        </>
      )}
      {!!cost && (
        <div className="data-line credit-note">
          <small>
            −{cost} {cost === 1 ? 'credit' : 'credits'} · {balance} left after lookup
          </small>
          <a href="/credits" target="_blank" rel="noreferrer">
            Refill settings ↗
          </a>
        </div>
      )}
    </section>
  )
}
