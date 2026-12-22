// Service prices in USDC base units. The model can choose names only.
export const catalog = {
  helius: { name: 'Helius', summary: 'Wallet activity', price: 150_000 },
  jupiter: { name: 'Jupiter', summary: 'Token prices', price: 50_000 },
  firecrawl: { name: 'Firecrawl', summary: 'Web research', price: 200_000 },
} as const

export const tools = Object.keys(catalog) as Tool[]
export type Tool = keyof typeof catalog

export const examples = [
  'What did this wallet buy most recently?',
  'How much are the tokens in this wallet worth?',
  'Research the projects behind my holdings and value the portfolio.',
]

export type Step = {
  tool: Tool
  id: string
  price: number
  fee?: number
  receiver?: string
  task?: string
  signature?: string
  result?: string
}

export type Research = {
  id: string
  engine: string
  budget: number
  cap: number
  buyer: string
  merchant: string
  delegate: string
  budgetId?: string
  state:
    | 'review'
    | 'approving'
    | 'working'
    | 'sending'
    | 'confirming'
    | 'done'
    | 'failed'
    | 'revoking'
    | 'revoked'
  steps: Step[]
  report?: string
  error?: string
  approval?: string
  revocation?: string
  approvalId?: string
  revokeId?: string
  started?: number
}

export function inProgress(run?: Research | null) {
  return !!run && ['approving', 'working', 'sending', 'confirming', 'revoking'].includes(run.state)
}

export function spent(run: Research) {
  return run.steps.reduce(
    (sum, step) => (step.signature ? sum + step.price + (step.fee ?? 0) : sum),
    0,
  )
}

export function usdc(units: number) {
  return (units / 1_000_000).toFixed(6).replace(/0{1,4}$/, '')
}
