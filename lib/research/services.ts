import type { Step, Tool } from './catalog'

// Server-only fixtures. The wallet used to pay is never the subject of a lookup.
const holdings = [
  {
    symbol: 'SOL',
    units: 2.5,
    price: 148,
    project: 'Solana',
    description: 'A high-throughput network for payments and applications.',
  },
  {
    symbol: 'JUP',
    units: 120,
    price: 0.72,
    project: 'Jupiter',
    description: 'An exchange aggregator that compares swap routes on Solana.',
  },
  {
    symbol: 'JTO',
    units: 35,
    price: 2.4,
    project: 'Jito',
    description: 'Liquid staking and block-building infrastructure for Solana.',
  },
]
const recent = ['Bought 120 JUP for 82 USDC', 'Received 2.5 SOL', 'Bought 35 JTO for 79 USDC']
const value = (token: (typeof holdings)[number]) => token.price * token.units
const total = holdings.reduce((sum, token) => sum + value(token), 0)
const money = (value: number) => '$' + value.toFixed(2)

export function readService(tool: Tool, question: string, walletRead: boolean) {
  const mentioned = holdings.filter((token) =>
    new RegExp('\\b(' + token.symbol + '|' + token.project + ')\\b', 'i').test(question),
  )
  const tokens = !walletRead && mentioned.length ? mentioned : holdings

  switch (tool) {
    case 'helius':
      return (
        'Holdings · ' +
        holdings.map((t) => t.units + ' ' + t.symbol).join(', ') +
        '\nLatest first · ' +
        recent.join(' · ')
      )
    case 'jupiter':
      return (
        tokens.map((t) => t.symbol + ' ' + money(t.price)).join('  ·  ') +
        (walletRead ? '\nPortfolio value · ' + money(total) : '')
      )
    case 'firecrawl':
      return tokens.map((t) => t.project + ' — ' + t.description).join('\n')
  }
}

// Combine only the data unlocked by confirmed payments.
export function summarize(steps: Step[], question: string) {
  const has = (tool: Tool) => steps.some((step) => step.tool === tool && step.signature)
  if (!has('helius')) return
  if (has('jupiter')) {
    const largest = holdings.reduce((a, b) => (value(a) > value(b) ? a : b))
    const share = ((100 * value(largest)) / total).toFixed(1)
    return (
      'The sample wallet holds ' +
      money(total) +
      ' across ' +
      holdings.length +
      ' tokens. ' +
      largest.symbol +
      ' makes up ' +
      share +
      '% (' +
      money(value(largest)) +
      ').'
    )
  }
  if (/bought|buy|purchase|recent|latest/i.test(question)) return 'Latest purchase · ' + recent[0]
  return 'The sample wallet holds ' + holdings.map((token) => token.symbol).join(', ') + '.'
}
