import { useEffect, useRef, useState, useEffectEvent } from 'react'
import { ArrowUpRight, Check, Clock3 } from 'lucide-react'
import { sol, type Swap } from '@/lib/swap/state'
import type { Execution } from '@/types/type'

export const money = (units: number) =>
  (units / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
export const receiptUrl = (signature: string) =>
  'https://explorer.solana.com/tx/' + signature + '?cluster=devnet'
export const clock = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.ceil((until - now) / 1000)
  return (
    <time dateTime={new Date(until).toISOString()} title={clock(until)}>
      {seconds > 0
        ? 'Next check in ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
        : 'Watching for a qualifying quote'}
    </time>
  )
}

export function useExecutionFeed(
  receipts: Execution[] | undefined,
  append: (batch: Execution[]) => void,
) {
  const cursor = useRef<number | null>(null)
  const deliver = useEffectEvent(append)
  useEffect(() => {
    if (!receipts) return
    const timer = setTimeout(() => {
      const key = 'refill:activity:sequence'
      const latest = receipts[0]?.sequence ?? 0
      const previous = cursor.current ?? Number(sessionStorage.getItem(key) ?? latest)
      if (cursor.current !== null && latest <= cursor.current) return
      cursor.current = latest
      sessionStorage.setItem(key, String(latest))
      const added = receipts.filter((event) => event.sequence > previous).reverse()
      if (added.length) deliver(added)
    }, 0)
    return () => clearTimeout(timer)
  }, [receipts])
}

export function ExecutionCard({
  event,
  current,
  paused,
}: {
  event: Execution
  current?: Swap | null
  paused?: boolean
}) {
  const { swap, fee, amount, remaining } = event
  const scheduleLeft =
    swap?.mode === 'autonomous' && remaining === undefined
      ? (swap.total - swap.index) * (amount + fee)
      : undefined
  const next =
    swap?.next &&
    current?.id === swap.id &&
    current.state === 'watching' &&
    current.notBefore === swap.next
      ? swap.next
      : null
  return (
    <section className="glass execution-card" aria-label={event.label + ' completed'}>
      <div className="data-line">
        <strong>
          <Check size={16} />
          {event.label}
          {amount ? ' completed' : ''}
        </strong>
        <a target="_blank" rel="noreferrer" href={receiptUrl(event.signature)}>
          Receipt <ArrowUpRight size={13} />
        </a>
      </div>
      {amount > 0 && (
        <div className="fill-values">
          <div>
            <small>Spent</small>
            {money(amount)} USDC
          </div>
          <div>
            <small>Relay fee</small>
            {money(fee)} USDC
          </div>
          {swap && (
            <div>
              <small>Native SOL spent</small>
              {swap.nativeSpent === null ? 'Unavailable' : swap.nativeSpent / 1e9 + ' SOL'}
            </div>
          )}
        </div>
      )}
      {swap && (
        <small>
          Received {sol(swap.output)} WSOL · {swap.mode} · {swap.id.slice(0, 6)}
        </small>
      )}
      <div className="data-line fill-foot">
        <small>
          {remaining !== undefined
            ? 'Budget left · ' + money(remaining) + ' USDC'
            : scheduleLeft !== undefined
              ? 'Plan left · ' + money(scheduleLeft) + ' USDC'
              : clock(event.time)}
        </small>
        {next ? (
          <small>
            <Clock3 size={13} />
            {paused ? 'Paused' : <Countdown until={next} />}
          </small>
        ) : (
          (remaining !== undefined || scheduleLeft !== undefined) && (
            <small>{clock(event.time)}</small>
          )
        )}
      </div>
    </section>
  )
}
