import { balances } from '../solana/devnet'
import { spendCredit, user, db } from '../database'
import type { WalletReport } from '@/types/type'

type Output = {
  type: string
  content?: { type: string; text: string }[]
}

export async function explain(report: WalletReport, owner: string, question: string) {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('AI explanations are disabled on this server.')
  const { usdc, allowance, sol } = await balances(owner)
  const receipts = report.rows.map(({ kind, change, fee, sent }) => ({ kind, change, fee, sent }))
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
      store: false,
      max_output_tokens: 300,
      instructions: [
        'Answer the question using only the supplied Solana Devnet facts. Use up to three short sentences.',
        'Receipts are newest first. All receipt amounts are USDC. Change includes fees. A null fee is unknown.',
        'Allowance is spending authority, not an additional balance. Devnet tokens are for testing.',
        'Never advise transferring funds or signing transactions. Do not guess identities or describe unobserved history.',
        'If the question is unrelated or cannot be answered from these facts, state the limitation.',
      ].join(' '),
      input: JSON.stringify({
        question,
        usdc,
        sol,
        allowance,
        receipts,
        verifiedFees: report.verifiedFees,
        omitted: report.missing,
      }),
    }),
  })
  if (!response.ok) throw new Error('AI unavailable. No credit spent.')
  const result: { status: string; output: Output[] } = await response.json()
  const answer = result.output
    .flatMap((item) => item.content ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text)
    .join(' ')
    .trim()
  if (result.status !== 'completed' || !answer)
    throw new Error('No complete answer. No credit spent.')
  return answer
}

// Bound the server operator's API usage even if visitors repeatedly create new sessions.
db.exec('CREATE TABLE IF NOT EXISTS ai_usage (day TEXT PRIMARY KEY, requests INTEGER NOT NULL)')
const busy = new Set<string>()

export async function ask(id: string, owner: string, question: string, data: WalletReport) {
  if (!process.env.OPENAI_API_KEY) throw new Error('AI explanations are disabled on this server.')
  if (typeof question !== 'string' || !question.trim() || question.length > 240)
    throw new Error('Enter a question of up to 240 characters.')
  if (!user(id)?.balance) throw new Error('You need one API credit for an AI explanation.')
  if (busy.has(id)) throw new Error('An explanation is already in progress.')
  const day = new Date().toISOString().slice(0, 10)
  const reserved = db
    .prepare(
      'INSERT INTO ai_usage VALUES (?,1) ON CONFLICT(day) DO UPDATE SET requests=requests+1 WHERE requests<50',
    )
    .run(day)
  if (!reserved.changes) throw new Error('Daily AI request limit reached.')
  busy.add(id)
  try {
    const answer = await explain(data, owner, question)
    spendCredit(id, 'AI wallet explanation')
    return answer
  } finally {
    busy.delete(id)
  }
}
