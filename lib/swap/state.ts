import type { Strategy } from './strategy'

export const modes = ['standard', 'relayer', 'autonomous'] as const
export type Mode = (typeof modes)[number]
export type Swap = {
  mode: Mode
  networkFee?: number
  id: string
  buyer: string
  delegate: string
  budgetId?: string
  target: string
  plan: Strategy
  quotedAt: number
  notBefore?: number
  routes: { pool: string; output: string }[]
  minimum: string
  fee: string
  state:
    | 'review'
    | 'signing'
    | 'checking'
    | 'watching'
    | 'sending'
    | 'confirming'
    | 'done'
    | 'stopped'
    | 'failed'
    | 'revoking'
    | 'revoked'
  expires: number
  approval?: string
  pool?: string
  task?: string
  fills?: { signature: string; output: string; pool: string }[]
  signature?: string
  output?: string
  receiver?: string
  payer?: string
  error?: string
  revokeId?: string
  revocation?: string
  sentAt?: number
}
export function active(state: Swap['state']) {
  return ['checking', 'watching', 'sending', 'confirming', 'revoking'].includes(state)
}
export function sol(amount: string) {
  const units = BigInt(amount)
  return units / 1000000000n + '.' + (units % 1000000000n).toString().padStart(9, '0')
}
