export const NETWORK = 'solana:devnet'

// USDC uses six decimal places. The price is for a whole pack.
export const CREDIT_PRICE = 1_000_000n
export const CREDITS_PER_PACK = 10
export const REFILL_THRESHOLD = 2
export const BUDGETS = [1, 5, 10]
export const DURATIONS = [1, 8, 24]
export const MAX_FEE = 50_000n

// Format amounts for display only. Transactions keep the original bigint values.
export function formatUsdc(amount: bigint) {
  const whole = amount / 1_000_000n
  const fraction = (amount % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}
