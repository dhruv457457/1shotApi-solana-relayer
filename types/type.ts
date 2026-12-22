import type { useWallet } from '@/hooks/useWallet'
import type { useCredits } from '@/hooks/useCredits'
import type { OWSProxy } from '@1shotapi/ows-provider'
import type { ReactNode } from 'react'

// Workshop and credits

export type Stage = 'credits' | 'purchase' | 'agent'

export type Action = 'buy' | 'approve' | 'revoke'

export type Balances = { sol: number; usdc: number; allowance: number; delegate: string | null }

export type WalletActivity = {
  signature: string
  time: number | null
  change: string
  fee: string | null
  sent: string | null
  kind: string
}

export type WalletReport = {
  rows: WalletActivity[]
  missing: number
  checkedAt: number
  verifiedFees: string
  answer?: string
}

export type Entry = { label: string; delta: number; time: number; signature?: string }

export type Policy = {
  amount: number
  hours: number
  swaps: boolean
  research: boolean
  credits: boolean
  auto: boolean
}

export type Budget = Policy & {
  scheduled: number
  id: string
  delegate: string
  owner: string
  merchant: string
  remaining: number
  expires: number
  expired: boolean
  paused: boolean
}

export type Execution = {
  sequence: number
  time: number
  signature: string
  label: string
  amount: number
  fee: number
  remaining?: number
  swap?: {
    id: string
    index: number
    total: number
    output: string
    nativeSpent: number | null
    mode?: import('@/lib/swap/state').Mode
    next?: number
  }
}
export type AgentActivity = {
  spent: number
  fees: number
  receipts: Execution[]
  pending?: string
}

export type Dashboard = {
  activity: AgentActivity
  budget?: Budget
  balance: number
  entries: Entry[]
  active: boolean
  owner: string | null
  merchant: string
  pending: boolean
  error: string | null
}

// 1Shot Wallet and public relayer

export type WalletProxy = OWSProxy

export type Capabilities = {
  feePayer: string
  tokens: { mint: string; feeReceiverTokenAccount: string }[]
}

export type FeeAccounts = { feePayer: string; feeReceiver: string }

export type Quote = {
  success: boolean
  requiredPaymentAmount: string
  context: string
  error?: string
}

export type RelayPayload = { transaction: string; context: string }

export type RelayerTask = {
  status: number
  receipt?: { transactionHash: string }
}

// Orders and storage

export type OrderInput = { kind: Action; buyer: string; merchant: string; policy?: Policy }

export type Purchase = OrderInput & {
  sign: (message: string) => Promise<string>
}

export type PreparedOrder = { id: string; message: string; signOnly?: boolean }

export type OrderReceipt = { id: string; signature: string; action: 'receipt' }

export type Order = {
  input?: bigint
  allowance?: bigint
  id: string
  action: Action
  buyer: string
  merchant: string
  delegate: string
}

export type SavedOrder = Order & {
  session: string
  automated: number
  created: number
  state: string
  task: string | null
  signature: string | null
}

export type Account = {
  balance: number
  owner: string | null
  merchant: string | null
  active: number
  seed: Uint8Array
  error: string | null
}

// Solana Devnet

export type TokenInfo = {
  mint: string
  owner: string
  tokenAmount: { amount: string }
  delegate?: string
  delegatedAmount?: { amount: string }
}

export type Operation = {
  type: string
  info: {
    source?: string
    account?: string
    destination?: string
    mint?: string
    delegate?: string
    authority?: string
    owner?: string
    tokenAmount?: { amount: string }
  }
}

export type Receipt = {
  meta: { err: unknown } | null
  transaction: {
    message: {
      accountKeys: { pubkey: string; signer: boolean }[]
      instructions: { programId: string; parsed?: string | Operation }[]
    }
  }
}

// Component props

export type WalletSession = ReturnType<typeof useWallet>
export type Panel = 'help' | 'wallet' | 'activity' | 'buy' | 'auto'
export type Run = (
  label: string,
  task: () => void | Promise<void>,
  success?: string,
) => Promise<void>

export type CreditDashboardProps = { stage: Stage }
export type ActivityProps = { data?: Dashboard }
export type DialogProps = { title: string; children: ReactNode; close: () => void }

export type CreditCardProps = CreditDashboardProps & {
  data?: Dashboard
  busy: boolean
  open: (panel: Panel) => void
  onRequest: () => void
}

export type WalletButtonProps = { wallet: WalletSession; busy: boolean; onClick: () => void }

type WalletActions = {
  wallet: WalletSession
  run: Run
  connect: () => void
}

export type WalletMenuProps = WalletActions & { autoRefill: boolean }

export type CheckoutProps = WalletActions & {
  panel: 'buy' | 'auto'
  credits: ReturnType<typeof useCredits>
  disabled: boolean
}

export type StatusProps = {
  credits: ReturnType<typeof useCredits>
  busy: string
  notice: string
  error: string
  onDismiss: () => void
  onActivity: () => void
}

export type WorkshopLayoutProps = CreditDashboardProps & {
  onHelp: () => void
  walletButton: ReactNode
  children: ReactNode
}
