import { Check, Circle, CircleAlert, Clock3, ArrowUpRight } from 'lucide-react'
import { costOf, labelFor } from '@/lib/insights/tools'
import { REFILL_THRESHOLD } from '@/lib/config'
import { inputLabel, threshold } from '@/lib/swap/strategy'
import { clarification, type Checklist, type Item } from '@/lib/agent/tasks'
import type { Budget, Execution } from '@/types/type'
import type { Swap } from '@/lib/swap/state'
import { money } from './execution'
import { swapStatus } from './activity-center'

type Props = {
  list: Checklist
  budget?: Budget
  owner: string
  credits: number | null
  receipts?: Execution[]
  auto: boolean
  pending: boolean
  strategies: Swap[]
  latest?: Swap | null
  stopped: string[]
  issues: Pick<Swap, 'id' | 'error'>[]
  disabled: boolean
  selected?: number
  choose: (index: number) => void
  hide: () => void
}
type Row = {
  title: string
  detail: string
  button?: string
  state?: 'done' | 'live' | 'needs'
  blocked?: boolean
}

function describe(item: Item, p: Props): Row {
  const { owner, budget, credits, list, receipts } = p
  const reason = !owner
    ? 'Connect your wallet'
    : !budget
      ? 'No shared budget'
      : budget.owner !== owner
        ? 'Switch to the approved wallet'
        : budget.paused
          ? 'Budget paused'
          : budget.expired
            ? 'Budget expired'
            : !budget.remaining
              ? 'Budget used up'
              : ''
  if (item.kind === 'budget') {
    const mismatch =
      budget && item.requested !== undefined && budget.amount !== item.requested * 1e6
    const detail =
      reason ||
      (budget
        ? money(budget.remaining - budget.scheduled) +
          ' USDC available · ' +
          money(budget.amount) +
          ' approved'
        : '')
    return {
      title: 'Shared budget',
      detail: detail + (mismatch ? ' · Requested ' + item.requested + ' USDC' : ''),
      state: reason || mismatch ? 'needs' : 'done',
      button: !owner ? 'Connect' : 'Manage',
    }
  }
  if (item.kind === 'refill') {
    const filled = receipts?.some((r) => r.sequence > list.since && r.label === 'Automatic refill')
    const off = reason || (!budget?.auto || !p.auto ? 'Auto-refill is off' : '')
    const status =
      credits === null
        ? 'Checking credits…'
        : credits > REFILL_THRESHOLD
          ? credits + ' credits left · Refills at ' + REFILL_THRESHOLD + ' or fewer'
          : p.pending
            ? 'Waiting for payment confirmation'
            : 'Threshold reached · Waiting for a refill'
    return {
      title: 'Auto-refill',
      detail: filled ? '10 credits added · ' + credits + ' available' : off || status,
      state: filled ? 'done' : off ? 'needs' : 'live',
      button: off ? (!owner ? 'Connect' : 'Manage') : undefined,
    }
  }
  if (item.kind === 'read') {
    const cost = costOf(item.call)
    const needsWallet = !owner && item.call.name !== 'sol_chart'
    const low = credits !== null && credits < cost
    const detail = cost ? cost + (cost === 1 ? ' credit' : ' credits') : 'Free'
    const status = item.status
    return {
      title: labelFor(item.call),
      detail:
        status === 'done'
          ? 'Complete'
          : status === 'running'
            ? 'Reading data…'
            : status === 'partial'
              ? 'Partial results · No charge'
              : status === 'error'
                ? 'Lookup failed'
                : low
                  ? 'Insufficient credits'
                  : item.call.name === 'wallet_report'
                    ? 'Transactions, net USDC and relay fees'
                    : item.call.name === 'wallet_balances'
                      ? 'SOL, USDC and delegated amount'
                      : 'Coinbase market data',
      state:
        status === 'done' ? 'done' : status === 'running' ? 'live' : status ? 'needs' : undefined,
      button:
        status === 'done' || status === 'running'
          ? undefined
          : needsWallet
            ? 'Connect'
            : status
              ? 'Retry · ' + detail
              : cost
                ? 'Run · ' + detail
                : 'Run',
      blocked: !needsWallet && low,
    }
  }
  if (item.kind === 'unknown')
    return { title: 'Needs clarification', detail: item.text, state: 'needs' }
  const { draft, id } = item
  const plan = draft.strategy
  const total = plan?.cycles ?? draft.cycles
  const title =
    draft.kind === 'repeat'
      ? total
        ? total + ' recurring swaps'
        : 'Recurring swaps'
      : draft.kind === 'conditional'
        ? 'Conditional swap'
        : 'USDC → WSOL'
  if (!plan) return { title, detail: clarification(draft), button: 'Set details', state: 'needs' }
  const active = p.strategies.find((s) => s.id === id)
  const latest = p.latest?.id === id ? p.latest : undefined
  const filled = id ? (receipts?.find((r) => r.swap?.id === id)?.swap?.index ?? 0) : 0
  if (id && (filled === (total ?? 1) || latest?.state === 'done'))
    return { title, detail: (total ?? 1) + ' of ' + (total ?? 1) + ' confirmed', state: 'done' }
  if (active)
    return {
      title,
      detail:
        (active.fills?.length ?? filled) +
        ' of ' +
        (total ?? 1) +
        ' confirmed · ' +
        swapStatus(active),
      state: 'live',
      button: 'Activity',
    }
  const issue = p.issues.find((s) => s.id === id)
  if (issue || (id && p.stopped.includes(id)) || latest?.state === 'stopped')
    return { title, detail: issue?.error || 'Stopped', state: 'needs' }
  if (id && latest?.state !== 'review')
    return { title, detail: 'Check Activity for the latest status', button: 'Activity' }
  const detail =
    inputLabel(plan) +
    ' USDC' +
    (plan.interval ? ' every ' + plan.interval + ' min' : '') +
    (plan.delay ? ' after ' + plan.delay + ' min' : '') +
    (plan.percent ? ' · ' + threshold(plan) : '')
  const needsGrant = !!budget && (reason || !budget.swaps)
  if (needsGrant)
    return {
      title,
      detail: reason || 'Swap permission is off',
      button: !owner ? 'Connect' : 'Manage',
      state: 'needs',
    }
  return {
    title,
    detail,
    button: !owner ? 'Connect' : latest ? 'View quote' : 'Review swap',
  }
}

export function TaskList(p: Props) {
  const rows = p.list.items.map((item) => describe(item, p))
  const done = rows.filter((row) => row.state === 'done').length
  return (
    <section className="glass checklist" aria-label="Task checklist">
      <div className="data-line">
        <strong>Your plan</strong>
        <small aria-live="polite">
          {done} of {rows.length} complete
        </small>
        <button onClick={p.hide}>Collapse</button>
      </div>
      <ol>
        {rows.map((row, i) => {
          const Icon =
            row.state === 'done'
              ? Check
              : row.state === 'live'
                ? Clock3
                : row.state === 'needs'
                  ? CircleAlert
                  : Circle
          return (
            <li
              key={i}
              data-status={row.state}
              aria-current={p.selected === i ? 'step' : undefined}
            >
              <Icon size={16} aria-hidden />
              <div>
                <b>{row.title}</b>
                <small>{row.detail}</small>
              </div>
              {row.button && (
                <button disabled={p.disabled || row.blocked} onClick={() => p.choose(i)}>
                  {row.button}
                  <ArrowUpRight size={13} />
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
