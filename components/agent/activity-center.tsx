import { useEffect, useEffectEvent, useRef } from 'react'
import { Activity, ArrowUpRight, Clock3, PanelRightClose, ShieldCheck } from 'lucide-react'
import { active, type Swap } from '@/lib/swap/state'
import { threshold, inputUnits, inputLabel } from '@/lib/swap/strategy'
import { catalog, inProgress, spent, type Research } from '@/lib/research/catalog'
import type { Dashboard } from '@/types/type'
import { Countdown, clock, money, receiptUrl } from './execution'

type Props = {
  account: Dashboard | null
  strategies: Swap[]
  failures: Pick<Swap, 'id' | 'error'>[]
  research?: Research | null
  onBudget: () => void
  close: () => void
  stop: (id: string) => void
  locked: boolean
}

export function swapStatus(s: Swap) {
  return {
    checking: 'Verifying permission',
    signing: 'Wallet approval',
    watching: 'Monitoring pools',
    sending: 'Submitting swap',
    confirming: 'Confirming swap',
    revoking: 'Revoking allowance',
    review: 'Review',
    done: 'Complete',
    stopped: 'Stopped',
    failed: 'Failed',
    revoked: 'Revoked',
  }[s.state]
}
export function running(s?: Swap | null) {
  return !!s && active(s.state)
}

export function ActivityCenter({
  account,
  strategies,
  failures,
  research,
  onBudget,
  close,
  stop,
  locked,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const dismiss = useEffectEvent(close)
  useEffect(() => {
    const el = dialog.current!
    const wide = matchMedia('(min-width: 1240px)')
    function display() {
      el.close()
      if (wide.matches) el.show()
      else el.showModal()
    }
    function escape(event: KeyboardEvent) {
      if (wide.matches && event.key === 'Escape') dismiss()
    }
    display()
    wide.addEventListener('change', display)
    document.addEventListener('keydown', escape)
    return () => {
      wide.removeEventListener('change', display)
      document.removeEventListener('keydown', escape)
      el.close()
    }
  }, [])
  const activity = account?.activity
  const budget = account?.budget
  const plan = strategies.find((s) => s.mode === 'autonomous' && !s.budgetId)
  const task = research && inProgress(research) ? research : null
  const scheduleLeft =
    plan && !plan.budgetId && plan.state !== 'checking' && plan.state !== 'revoking'
      ? ((plan.plan.cycles ?? 1) - (plan.fills?.length ?? 0)) *
        (Number(inputUnits(plan.plan)) + Number(plan.fee))
      : task && !task.budgetId && !['approving', 'revoking'].includes(task.state)
        ? task.cap - spent(task)
        : undefined
  const nextTool = task?.steps.find((step) => !step.signature)
  const pending = [
    activity?.pending,
    ...strategies
      .filter((s) => s.state !== 'watching')
      .map((s) => swapStatus(s) + ' · ' + s.id.slice(0, 6)),
    task && task.state !== 'working' && 'Research · ' + task.state,
  ].filter(Boolean)
  const paused = budget?.paused || budget?.expired
  const auto = account?.active
  return (
    <dialog
      className="agent-drawer"
      ref={dialog}
      aria-labelledby="center-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="drawer-body">
        <div className="data-line">
          <h2 id="center-title">Agent activity</h2>
          <button className="close-drawer" aria-label="Close activity" onClick={close}>
            <PanelRightClose size={18} />
          </button>
        </div>
        <small className="drawer-network">
          <i /> Solana Devnet · This session
        </small>
        <section className="agent-ledger">
          <div className="data-line">
            <span>Total spent</span>
            <small>Including relay fees</small>
          </div>
          <div className="total-spent">
            {activity ? money(activity.spent) : '—'} <small>USDC</small>
          </div>
          <div className="data-line">
            <span>Relay fees paid</span>
            <b>{activity ? money(activity.fees) : '—'} USDC</b>
          </div>
          <div className="data-line">
            <span>
              {budget || scheduleLeft === undefined ? 'Budget left' : 'Plan allowance left'}
            </span>
            <b>
              {budget
                ? money(budget.remaining) + ' USDC'
                : scheduleLeft !== undefined
                  ? money(scheduleLeft) + ' USDC'
                  : account
                    ? 'No shared budget'
                    : '—'}
            </b>
          </div>
          {!!budget?.scheduled && (
            <div className="data-line">
              <span>Scheduled</span>
              <b>{money(budget.scheduled)} USDC</b>
            </div>
          )}
          {budget && (
            <progress
              aria-label="Remaining delegated budget"
              max={budget.amount}
              value={budget.remaining}
            />
          )}
          <button onClick={onBudget} disabled={locked || !account}>
            <ShieldCheck size={15} />
            {budget?.paused ? 'Paused · ' : budget?.expired ? 'Expired · ' : ''}Manage budget{' '}
            <ArrowUpRight size={14} />
          </button>
        </section>
        <section>
          <h3>
            Active strategies <span>{strategies.length + Number(!!task) + Number(!!auto)}</span>
          </h3>
          {strategies.map((plan) => (
            <div key={plan.id} className="agent-job">
              <div className="data-line">
                <b>{inputLabel(plan.plan)} USDC → WSOL</b>
                <small>
                  {plan.fills?.length ?? 0} / {plan.plan.cycles ?? 1} filled
                </small>
              </div>
              <small>
                {plan.mode} · {plan.id.slice(0, 6)} · {threshold(plan.plan)}
              </small>
              <div className="job-next">
                <Clock3 size={14} />
                {plan.state !== 'watching' ? (
                  swapStatus(plan)
                ) : paused ? (
                  'Budget inactive'
                ) : plan.notBefore ? (
                  <Countdown until={plan.notBefore} />
                ) : (
                  swapStatus(plan)
                )}
              </div>
              {plan.state === 'watching' && (
                <small>
                  {!paused && plan.notBefore && plan.notBefore > plan.quotedAt
                    ? 'Scheduled ' + clock(plan.notBefore) + ' · '
                    : ''}
                  Deadline {clock(plan.expires)}
                </small>
              )}
              {['watching', 'checking'].includes(plan.state) && (
                <button
                  className="halt"
                  disabled={locked}
                  onClick={() => stop(plan.id)}
                  aria-label={'Stop strategy ' + plan.id.slice(0, 6)}
                >
                  Stop strategy
                </button>
              )}
            </div>
          ))}
          {task && (
            <div className="agent-job">
              <b>Sample research</b>
              <small>
                {nextTool ? catalog[nextTool.tool].name + ' · ' : ''}
                {task.state}
              </small>
            </div>
          )}
          {auto && (
            <div className="agent-job">
              <b>Automatic refill</b>
              <small>10 credits at 2 or fewer · {account.balance} left</small>
            </div>
          )}
          {failures.length > 0 && (
            <details>
              <summary>Recent swap issues ({failures.length})</summary>
              {failures.map((item) => (
                <p key={item.id}>
                  {item.id.slice(0, 6)} · {item.error}
                </p>
              ))}
            </details>
          )}
          {!strategies.length && !task && !auto && (
            <p>No active strategies. Start a swap in chat or enable auto-refill.</p>
          )}
        </section>
        <section>
          <h3>
            Pending transactions <span>{pending.length}</span>
          </h3>
          {pending.length ? (
            pending.map((item) => (
              <div className="job-next" key={String(item)}>
                <Activity size={15} />
                {item}
              </div>
            ))
          ) : (
            <p>No transactions awaiting confirmation.</p>
          )}
          {account?.error && <p role="alert">{account.error}</p>}
        </section>
        <section>
          <h3>Receipts {activity?.receipts.length === 50 && <span>Latest 50</span>}</h3>
          {activity?.receipts.map((event) => (
            <a
              className="ledger-entry"
              key={event.signature}
              href={receiptUrl(event.signature)}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                <b>{event.label}</b>
                {event.swap && (
                  <small>
                    {event.swap.mode} · {event.swap.id.slice(0, 6)}
                  </small>
                )}
                <small>
                  {new Date(event.time).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}{' '}
                  · {clock(event.time)}
                </small>
              </span>
              <span>
                {event.amount ? money(event.amount + event.fee) + ' USDC' : 'Confirmed'}{' '}
                <ArrowUpRight size={13} />
                {event.fee > 0 && <small>{money(event.fee)} fee</small>}
              </span>
            </a>
          ))}
          {!activity?.receipts.length && <p>Confirmed receipts will appear here.</p>}
          <small>
            Confirmed Refill transactions only. Separate wallet fees are excluded. Pending
            reservations can reduce the available budget before settlement.
          </small>
        </section>
      </div>
    </dialog>
  )
}
