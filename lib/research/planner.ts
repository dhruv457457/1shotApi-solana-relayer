import { randomBytes, randomUUID } from 'node:crypto'
import { createKeyPairSignerFromPrivateKeyBytes } from '@solana/kit'
import { MAX_FEE } from '../config'
import { catalog, tools, usdc, type Tool, type Research } from './catalog'
import { insert } from './store'

// A small local nearest-neighbor classifier. Each training question has one or more labels.
const training: [string, Tool[]][] = [
  ['wallet', ['helius']],
  ['wallet buy recently', ['helius']],
  ['holdings balances balance', ['helius']],
  ['recent activity transactions history transfers', ['helius']],
  ['latest purchase buy bought received', ['helius']],
  ['tokens own hold portfolio', ['helius']],
  ['helius', ['helius']],
  ['price quote prices jupiter', ['jupiter']],
  ['market rates cost worth', ['jupiter']],
  ['sol jup jto price', ['jupiter']],
  ['research projects overview background', ['firecrawl']],
  ['explain protocol descriptions docs', ['firecrawl']],
  ['web search firecrawl summary', ['firecrawl']],
  ['research jupiter', ['firecrawl']],
  ['jito solana overview', ['firecrawl']],
  ['value worth valuation', ['jupiter']],
  ['portfolio', ['helius']],
  ['price', ['jupiter']],
  ['research', ['firecrawl']],
  ['wallet price', ['helius', 'jupiter']],
  ['wallet transactions', ['helius']],
  ['portfolio worth', ['helius', 'jupiter']],
  ['token prices', ['jupiter']],
  ['jupiter price', ['jupiter']],
  ['project summaries', ['firecrawl']],
  ['jupiter prices', ['jupiter']],
  ['solana price', ['jupiter']],
  ['wallet worth', ['helius', 'jupiter']],
  ['portfolio value valuation', ['helius', 'jupiter']],
  ['holdings worth', ['helius', 'jupiter']],
  ['research holdings projects', ['helius', 'firecrawl']],
  ['explain tokens portfolio', ['helius', 'firecrawl']],
  ['research wallet value', ['helius', 'jupiter', 'firecrawl']],
  ['research projects holdings value portfolio', ['helius', 'jupiter', 'firecrawl']],
]

function words(text: string) {
  return [...new Set(text.toLowerCase().match(/[a-z]+/g) ?? [])]
}

const samples = training.map(([text, labels]) => ({ terms: words(text), labels }))
const weights = new Map(
  samples
    .flatMap((s) => s.terms)
    .map((word) => {
      const count = samples.filter((s) => s.terms.includes(word)).length
      return [word, Math.log(1 + samples.length / count) ** 2]
    }),
)

function classify(text: string) {
  const input = words(text).filter((word) => weights.has(word))
  if (!input.length) return []
  const score = (terms: string[]) => terms.reduce((sum, word) => sum + weights.get(word)!, 0)
  let best = 0
  let labels: Tool[] = []
  for (const sample of samples) {
    const overlap = sample.terms.filter((term) => input.includes(term))
    if (overlap.length < sample.labels.length) continue
    const similarity = score(overlap) / Math.sqrt(score(input) * score(sample.terms))
    if (similarity > best) {
      best = similarity
      labels = sample.labels
    }
  }
  return best >= 0.31 ? labels : []
}

export function chooseTools(question: string) {
  if (/\b(send|trade|swap|transfer|sell|stake|withdraw)\b/i.test(question)) return []
  if (
    !/\b(wallet|holdings|balances?|portfolio|activity|transactions?|purchases?|transfers?|bought|buy|received|tokens?|projects?|protocols?|helius|jupiter|firecrawl|sol|solana|jup|jto|jito|prices)\b/i.test(
      question,
    )
  )
    return []
  const labels = question
    .replace(/how much (?:is|are)/gi, 'worth ')
    .split(/\band\b|[,;+]/i)
    .flatMap(classify)
  return tools.filter((tool) => labels.includes(tool))
}

export async function plan(session: string, question: string, budget: number) {
  if (typeof question !== 'string' || !question.trim() || question.length > 300)
    throw new Error('Enter a task of up to 300 characters.')
  if (![250_000, 500_000, 1_000_000].includes(budget)) throw new Error('Choose a supported budget.')

  const steps = chooseTools(question).map((tool) => ({
    tool,
    id: randomUUID(),
    price: catalog[tool].price,
  }))
  if (!steps.length)
    throw new Error(
      'Try asking about sample wallet activity, SOL, JUP or JTO prices, or their projects.',
    )
  const cap = steps.reduce((sum, step) => sum + step.price + Number(MAX_FEE), 0)
  if (cap > budget)
    throw new Error(
      'This plan needs up to ' + usdc(cap) + ' USDC. Increase the budget or narrow the task.',
    )

  const seed = randomBytes(32)
  const signer = await createKeyPairSignerFromPrivateKeyBytes(seed)
  const run: Research = {
    id: randomUUID(),
    engine: 'Local intent classifier',
    budget,
    cap,
    steps,
    buyer: '',
    merchant: '',
    delegate: signer.address,
    state: 'review',
  }
  insert(session, question.trim(), run, seed)
  return run
}
