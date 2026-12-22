import type { WalletActivity } from '@/types/type'

export type Range = '1H' | '1D' | '7D'
export type Days = 7 | 10 | 30
export type Call =
  | { name: 'sol_chart'; range: Range }
  | { name: 'wallet_report'; days: Days }
  | { name: 'wallet_balances' }

export type PriceChart = { kind: 'chart'; range: Range; points: { time: number; price: number }[] }
export type ActivityRow = {
  signature: string
  time: number
  failed: boolean
  detail?: WalletActivity
}
export type ActivityReport = {
  kind: 'activity'
  owner: string
  days: Days
  dates: string[]
  rows: ActivityRow[]
  net: string
  fees: string
  missing: number
  partial: boolean
  checkedAt: number
}
export type Result =
  | PriceChart
  | ActivityReport
  | {
      kind: 'balance'
      owner: string
      sol: number
      usdc: number
      allowance: number
      delegate: string | null
    }
export type ToolEvent =
  | { type: 'step'; label: string }
  | { type: 'offer'; call: Call; id: string }
  | { type: 'result'; result: Result; cost: number; balance: number }
  | { type: 'error'; message: string }
  | { type: 'done' }

export function costOf(call: Call) {
  if (call.name === 'wallet_report') return 2
  return call.name === 'sol_chart' && call.range !== '1H' ? 1 : 0
}

export function labelFor(call: Call) {
  if (call.name === 'wallet_report') return call.days + '-day wallet report'
  if (call.name === 'wallet_balances') return 'Devnet balances'
  return 'SOL / USD · ' + call.range
}

// The model may choose a read tool. It cannot supply a price, address, instruction or credit cost.
export function validateCall(value: unknown): Call {
  if (value && typeof value === 'object' && 'name' in value) {
    if (value.name === 'wallet_balances') return { name: value.name }
    if (
      value.name === 'wallet_report' &&
      'days' in value &&
      (value.days === 7 || value.days === 10 || value.days === 30)
    )
      return { name: value.name, days: value.days }
    if (
      value.name === 'sol_chart' &&
      'range' in value &&
      (value.range === '1H' || value.range === '1D' || value.range === '7D')
    )
      return { name: value.name, range: value.range }
  }
  throw new Error('Unsupported lookup.')
}

// Offline routing also keeps market data requests separate from order instructions.
export function dataQueries(text: string) {
  const q = text.toLowerCase()
  const calls: Call[] = []
  if (
    /\b(sample|simulated|forecast|predict|prediction|btc|eth|swap|buy|sell|convert|drops?|falls?|if|triggers?|raydium|pools?|why|customize|how do|how does)\b/.test(
      q,
    )
  )
    return calls
  if (
    !/\b(fixed|simulated|predicted|credit|cost of)\b|price of (?!sol\b|solana\b|wsol\b)/.test(q) &&
    /\b(chart|price|prices|worth|trading at|rate|how much is|market value|sol\/usd|sol usd)\b/.test(
      q,
    ) &&
    (!/\b(devnet|gas|fee|fees|credits?)\b/.test(q) || q.includes('chart'))
  )
    calls.push({
      name: 'sol_chart',
      range: /\b(week|7d|7 days|seven days)\b/.test(q)
        ? '7D'
        : /\b(1 day|1d|24h|24 hours|today)\b/.test(q)
          ? '1D'
          : '1H',
    })
  if (
    (/\b(transactions?|txs?|activity|analytics|history|report|recap|summary|spending|spent|swaps)\b/.test(
      q,
    ) &&
      (!calls.length || /\b(my|wallet|transactions?|activity|report)\b/.test(q))) ||
    (/\bwallet\b/.test(q) && /\b(week|days|happened)\b/.test(q))
  )
    calls.push({
      name: 'wallet_report',
      days: /\b(30|thirty|month)\b/.test(q) ? 30 : /\b(10|ten)\b/.test(q) ? 10 : 7,
    })
  if (/\b(balances?|how much .*do i have|holdings)\b/.test(q) && !/research|projects/.test(q))
    calls.push({ name: 'wallet_balances' })
  return calls
}
