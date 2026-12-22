import { formatUsdc } from '../config'
import { INPUT, WINDOW_MS, FEE_LIMIT } from './config'

export const MAX_PERCENT = 20

export type Strategy = {
  amount?: number // integer micro-USDC per swap
  delay: number
  deadline: number
  condition: 'best' | 'drop' | 'more'
  percent: number
  cycles?: number
  interval?: number
  maxFee?: number
}

export const immediate: Strategy = {
  delay: 0,
  deadline: WINDOW_MS / 60_000,
  condition: 'best',
  percent: 0,
}

export function inputUnits(plan: Strategy) {
  const amount = plan.amount === undefined ? Number(INPUT) : plan.amount
  if (
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > Math.floor(Number.MAX_SAFE_INTEGER / 5) - Number(FEE_LIMIT)
  )
    throw new Error('Enter a positive USDC amount with up to six decimals.')
  return BigInt(amount)
}

export function requiresAgent(plan: Strategy) {
  return !!(
    plan.delay ||
    plan.condition !== 'best' ||
    plan.cycles ||
    plan.deadline !== immediate.deadline
  )
}

export function totalCost(plan: Strategy, fee: string) {
  return (inputUnits(plan) + BigInt(fee)) * BigInt(plan.cycles ?? 1)
}

export function inputLabel(plan: Strategy) {
  const [whole, fraction = ''] = formatUsdc(inputUnits(plan)).split('.')
  return whole + '.' + fraction.padEnd(2, '0')
}

export function parseAmount(text: string) {
  if (!/^(?:\d+\.?\d{0,6}|\.\d{1,6})$/.test(text) || text.length > 21)
    throw new Error('Use up to six decimals for USDC.')
  const [whole, fraction = ''] = text.split('.')
  return Number(
    inputUnits({
      ...immediate,
      amount: Number(BigInt(whole || '0') * 1000000n + BigInt(fraction.padEnd(6, '0'))),
    }),
  )
}

export function validateStrategy(plan: Strategy) {
  if (
    !plan ||
    !Number.isInteger(plan.delay) ||
    !Number.isInteger(plan.deadline) ||
    plan.delay < 0 ||
    plan.delay >= plan.deadline ||
    plan.deadline > immediate.deadline
  )
    throw new Error('Choose a delay shorter than the deadline, up to 10 minutes.')
  if (
    plan.condition === 'best'
      ? plan.percent !== 0
      : !['drop', 'more'].includes(plan.condition) ||
        !Number.isInteger(plan.percent) ||
        plan.percent < 1 ||
        plan.percent > MAX_PERCENT
  )
    throw new Error('Choose a whole percentage between 1% and 20%.')
  const { delay, deadline, condition, percent } = plan
  const result: Strategy = { delay, deadline, condition, percent }
  const units = inputUnits(plan)
  if (units !== INPUT) result.amount = Number(units)
  const { cycles, interval, maxFee } = plan
  if (cycles !== undefined || interval !== undefined) {
    if (
      !cycles ||
      !interval ||
      !Number.isInteger(cycles) ||
      !Number.isInteger(interval) ||
      cycles < 2 ||
      cycles > 5 ||
      interval < 1 ||
      delay + (cycles - 1) * interval >= deadline
    )
      throw new Error(
        'Schedule 2–5 swaps at least a minute apart. The last must start before the deadline.',
      )
    result.cycles = cycles
    result.interval = interval
  }
  if (maxFee !== undefined) {
    if (!Number.isInteger(maxFee) || maxFee <= 0 || maxFee > Number(FEE_LIMIT))
      throw new Error('Set a positive relay fee cap up to 0.02 USDC.')
    result.maxFee = maxFee
  }
  return result
}

// Round up to the nearest lamport. A 5% price drop buys 1 / 0.95 times the output.
export function minimumOutput(best: bigint, plan: Strategy) {
  const p = BigInt(plan.percent)
  if (plan.condition === 'drop') return (best * 100n + (99n - p)) / (100n - p)
  return (best * (plan.condition === 'more' ? 100n + p : 99n) + 99n) / 100n
}

export function timing(plan: Strategy) {
  const start = plan.delay ? 'After ' + minutes(plan.delay) : 'At start'
  return start + ' · stop at ' + plan.deadline + ' min'
}

function minutes(n: number) {
  return n + (n === 1 ? ' minute' : ' minutes')
}

export function threshold(plan: Strategy) {
  if (plan.condition === 'drop') return plan.percent + '% lower SOL price'
  if (plan.condition === 'more') return plan.percent + '% more WSOL'
  return '1% max slippage'
}

export function explain(plan: Strategy) {
  const when = plan.delay ? 'wait ' + minutes(plan.delay) + ' after starting, then ' : ''
  const limit =
    plan.condition === 'best'
      ? 'I’ll require at least 99% of the best preview.'
      : plan.condition === 'drop'
        ? 'I’ll only swap if the effective SOL price falls at least ' +
          plan.percent +
          '% from the preview.'
        : 'I’ll only swap if you get at least ' + plan.percent + '% more WSOL than the preview.'
  return (
    'I’ll ' +
    when +
    'compare both Raydium pools for ' +
    (plan.cycles
      ? plan.cycles +
        ' swaps of ' +
        inputLabel(plan) +
        ' USDC to WSOL each, at least ' +
        minutes(plan.interval!) +
        ' apart'
      : 'one swap of ' + inputLabel(plan) + ' USDC to wrapped SOL (WSOL)') +
    '. ' +
    (plan.maxFee
      ? 'The relay fee must be at most ' + formatUsdc(BigInt(plan.maxFee)) + ' USDC per swap. '
      : '') +
    limit +
    (requiresAgent(plan) ? ' The order expires ' + minutes(plan.deadline) + ' after starting.' : '')
  )
}
