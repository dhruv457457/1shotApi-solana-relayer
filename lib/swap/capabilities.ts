import { FEE_LIMIT, INPUT, pools } from './config'
import { immediate, MAX_PERCENT } from './strategy'
import { formatUsdc } from '../config'

const amount = (Number(INPUT) / 1_000_000).toFixed(2)
const minutes = immediate.deadline
const pricePrompt = 'What’s SOL worth now?'
const strategyPrompt = 'How can I customize a swap?'
const combined = 'Swap in 2 minutes only if SOL drops 3% within 8 minutes'

// The same product facts power direct answers and the model's context.
export const guides = {
  capabilities: {
    text:
      'I can check SOL’s market price, compare ' +
      pools.length +
      ' Raydium Devnet pools, report wallet activity and plan custom USDC → WSOL swaps. A shared agent budget supports simultaneous strategies with up to five swaps each.',
    suggestions: [pricePrompt, strategyPrompt, 'Compare both pools'],
  },
  integrations: {
    text: 'I use OpenRouter for conversation, Coinbase for SOL/USD and Solana RPC to simulate swaps against current Raydium Devnet pool balances. 1Shot Wallet signs. Standard sends directly to Solana, Relayer charges USDC, and Autonomous uses an SPL allowance. Helius, Jupiter and Firecrawl are sample services here.',
    suggestions: [pricePrompt, 'Compare both pools'],
  },
  data: {
    text: 'I can fetch SOL/USD from Coinbase without a wallet. Longer charts cost 1 credit. A 7, 10 or 30-day wallet report costs 2 credits. Connect a Devnet wallet to check balances and preview pool outputs, the minimum received and the 1Shot fee. The separate research demo uses sample data.',
    suggestions: [pricePrompt, 'Compare both pools'],
  },
  customize: {
    text: 'Try “Swap 0.25 USDC for WSOL now” or edit the amount in chat. Choose Standard to pay SOL or Relayer to pay USDC. Use Autonomous to add a delay, price target or recurring schedule.',
    suggestions: ['How do timed swaps work?', 'Swap in 2 minutes', combined],
  },
  strategies: {
    text:
      'Yes. You can wait up to ' +
      (minutes - 1) +
      ' minutes and require a 1–' +
      MAX_PERCENT +
      '% drop in the Devnet price or more WSOL for the same USDC. The deadline is at most ' +
      minutes +
      ' minutes after approval. If the target isn’t reached, the order expires.',
    suggestions: ['Swap in 2 minutes', 'Wait for 5% more WSOL', combined],
  },
  pricing: {
    text:
      'The ' +
      pools.length +
      ' Raydium pool addresses stay the same. Their quotes can change with pool balances. Your target uses the best Devnet preview as its baseline. Coinbase SOL/USD is for reference only. The agent can’t trigger on an exact dollar price.',
    suggestions: [pricePrompt, 'Compare both pools'],
  },
  limits: {
    text:
      'I support custom amounts with up to six decimals. The default is ' +
      amount +
      ' test USDC → WSOL per swap. Try “Swap every 2 minutes 3 times” for 2–5 swaps within 10 minutes. Clock times and dollar-price triggers are unavailable. The swap relay fee is capped at ' +
      formatUsdc(FEE_LIMIT) +
      ' USDC. Wallet approval costs extra.',
    suggestions: ['Swap every 2 minutes 3 times', 'Swap now with max fee 0.015 USDC'],
  },
}

export type Topic = keyof typeof guides | 'market'

export function topicFor(input: string): Topic | undefined {
  const q = input.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim()
  const question =
    /\b(what|which|how|can|could|does|do|is|are|tell|explain|why|support|possible)\b/.test(q)
  const order = /\b(swap|trade|buy|sell|order|send|exchange|purchase|convert)\b/.test(q)
  const target =
    /\b(if|when|under|above|below|drops?|falls?|reaches?|trigger|target|threshold|alert)\b|%/.test(
      q,
    )
  if (
    /\b(recurring|every|daily|weekly|dca|tomorrow|hourly)\b/.test(q) &&
    (order || q.includes('dca'))
  )
    return 'limits'
  if ((target || order) && /(?:\$\s*\d|\d+\s*(?:usd|dollars?)\b)/.test(q)) return 'pricing'
  if (
    question &&
    /\b(apis?|integrations?|providers?|data sources?|endpoints?|tech stack)\b/.test(q) &&
    /\b(use|uses|using|powered|work|which|what|behind|integrated|connected)\b/.test(q)
  )
    return 'integrations'
  if (
    question &&
    /\b(co?ustomi[sz]\w*|configur\w*|settings|options)\b/.test(q) &&
    !/\b(wallet|api key|rpc)\b/.test(q)
  )
    return 'customize'
  if (
    question &&
    /\b(strateg\w*|timers?|timed|time swaps?|schedul\w*|conditions?|price tab|price triggers?|set ?up)\b/.test(
      q,
    ) &&
    !/\d/.test(q)
  )
    return 'strategies'
  if (
    question &&
    /\b(fixed|simulated|fake|devnet|pool|raydium|baseline)\b/.test(q) &&
    /\b(prices?|quotes?|rates?|pricing|simulated)\b/.test(q) &&
    !order
  )
    return 'pricing'
  if (
    !order &&
    !target &&
    !/\b(yesterday|history|historical|past|tomorrow|prediction|forecast|btc|eth|fees?|gas|devnet)\b/.test(
      q,
    ) &&
    /\b(sol|solana)\b/.test(q) &&
    /\b(price|prices|worth|costs?|rate|trading at|market value|how much|sol\/usd|sol usd)\b/.test(q)
  )
    return 'market'
  if (/\bwhat\b.*\b(fetch|retrieve|look up|access|data|pull)\b/.test(q)) return 'data'
  if (/\bwhat\b.*\b(you|refill|agent|app)\b.*\bdo\b|\b(capabilities|features)\b/.test(q))
    return 'capabilities'
}
