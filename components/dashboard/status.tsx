import { Check } from 'lucide-react'
import type { StatusProps } from '@/types/type'

export function Status(props: StatusProps) {
  const { credits, busy, notice, error, onDismiss, onActivity } = props
  const { data, waiting, problem } = credits
  const latest = data?.entries[0]
  const issue = error || problem || data?.error

  if (busy) return <span>{busy}</span>
  if (issue) {
    return (
      <span>
        {issue} <button onClick={onDismiss}>{problem && !error ? 'Retry' : 'Dismiss'}</button>
      </span>
    )
  }

  if (waiting)
    return (
      <span>
        {data?.pending ? 'Checking Devnet confirmation…' : 'Waiting for the refill agent…'}
      </span>
    )
  if (latest?.signature) {
    return (
      <button onClick={onActivity}>
        <Check size={15} /> {latest.label} confirmed
      </button>
    )
  }

  return notice ? <span>{notice}</span> : null
}
