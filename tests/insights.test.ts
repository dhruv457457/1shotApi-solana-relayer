import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSigner } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { describe, feeTotal } from '../lib/insights/activity'
import { USDC } from '../lib/solana/devnet'
import type { WalletReport } from '@/types/type'

process.env.REFILL_DB = ':memory:'

test('USDC activity separates a matching 1Shot fee and declines ambiguous receipts', () => {
  const entry = { signature: 'example', blockTime: 1000, err: null }
  const relay = { feePayer: 'payer', feeReceiver: 'receiver' }
  const payment = (destination: string, amount: string) => ({
    programId: TOKEN_PROGRAM_ADDRESS,
    parsed: {
      type: 'transferChecked',
      info: { source: 'account', mint: USDC, destination, tokenAmount: { amount } },
    },
  })
  const balance = (amount: string) => [{ accountIndex: 1, mint: USDC, uiTokenAmount: { amount } }]
  const tx = {
    meta: { err: null, preTokenBalances: balance('2000000'), postTokenBalances: balance('990000') },
    transaction: {
      message: {
        accountKeys: [
          { pubkey: 'payer', signer: true },
          { pubkey: 'account', signer: false },
        ],
        instructions: [payment('merchant', '1000000'), payment('receiver', '10000')],
      },
    },
  }
  const row = describe(entry, tx, 'account', relay)!
  assert.equal(row.change, '-1.01')
  assert.equal(row.sent, '1')
  assert.equal(row.fee, '0.01')
  assert.equal(feeTotal([row, row, { ...row, fee: '0.000001' }]), '0.020001')
  assert.equal(describe(entry, tx, 'account', { ...relay, feeReceiver: 'other' })?.fee, null)
  assert.equal(describe(entry, tx, 'account', { ...relay, feePayer: 'other' })?.fee, null)
  assert.equal(describe(entry, tx, 'unrelated', relay), null)
  tx.meta.postTokenBalances = balance('0')
  assert.equal(describe(entry, tx, 'account', relay)?.fee, null)
})

test('AI explanation sends only facts and charges one session credit after a complete response', async (t) => {
  const { ask } = await import('../lib/insights/explain')
  const { openSession, dashboard } = await import('../lib/database')
  const session = openSession()
  const owner = (await generateKeyPairSigner()).address
  const report: WalletReport = {
    verifiedFees: '0.01',
    checkedAt: 1,
    missing: 0,
    rows: [
      {
        fee: '0.01',
        sent: '1',
        change: '-1.01',
        kind: 'Sent',
        signature: 'private-signature',
        time: null,
      },
    ],
  }
  delete process.env.OPENAI_API_KEY
  const query = () => ask(session, owner, 'What did I spend?', report)
  await assert.rejects(query(), /disabled/)
  process.env.OPENAI_API_KEY = 'fake-server-key'
  let fail = true
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body))
    if (body.method === 'getBalance') return Response.json({ result: { value: 0 } })
    if (body.method === 'getAccountInfo') return Response.json({ result: { value: null } })
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(body.store, false)
    assert.ok(!body.input.includes(owner))
    assert.ok(!body.input.includes('private-signature'))
    assert.equal(JSON.parse(body.input).receipts[0].fee, '0.01')
    if (fail) return new Response(null, { status: 503 })
    return Response.json({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: '1.01 USDC' }] }],
    })
  })
  await assert.rejects(query(), /No credit spent/)
  assert.equal(dashboard(session).balance, 4)
  fail = false
  assert.equal(await query(), '1.01 USDC')
  assert.equal(dashboard(session).balance, 3)
  assert.equal(dashboard(session).entries[0].label, 'AI wallet explanation')
})
