import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSigner } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { USDC, MEMO, tokenAccount } from '../lib/solana/devnet'
import { examples, spent } from '../lib/research/catalog'
import { NETWORK } from '../lib/config'

process.env.REFILL_DB = ':memory:'

test('the local planner selects only relevant services and enforces a cap before approval', async () => {
  const { plan, chooseTools } = await import('../lib/research/planner')
  const { load, activeRuns } = await import('../lib/research/store')
  assert.deepEqual(examples.map(chooseTools), [
    ['helius'],
    ['helius', 'jupiter'],
    ['helius', 'jupiter', 'firecrawl'],
  ])
  assert.deepEqual(chooseTools('weather in india'), [])
  assert.deepEqual(chooseTools('what is the price of BTC'), [])
  assert.deepEqual(chooseTools('how much is my portfolio worth'), ['helius', 'jupiter'])
  assert.deepEqual(chooseTools('what is the price of Jupiter'), ['jupiter'])
  assert.deepEqual(chooseTools('What’s in this wallet, and how much is it worth?'), [
    'helius',
    'jupiter',
  ])
  assert.deepEqual(chooseTools('What is the price of SOL?'), ['jupiter'])
  assert.deepEqual(chooseTools('Research Jito'), ['firecrawl'])
  assert.deepEqual(chooseTools('Send SOL to another wallet'), [])
  await assert.rejects(plan('one', examples[2], 500_000), /0.55/)
  assert.equal(load('one'), undefined)
  const run = await plan('one', examples[2], 1_000_000)
  assert.equal(run.cap, 550_000)
  assert.equal(run.state, 'review')
  assert.equal(load('other', run.id), undefined)
  assert.equal(activeRuns().length, 0)
  assert.ok(!('seed' in run))
})

test('one approval pays for two services once each and only verified receipts unlock results', async (t) => {
  const { plan } = await import('../lib/research/planner')
  const { prepare, submitSignature } = await import('../lib/research/permissions')
  const { advance } = await import('../lib/research/runner')
  const { load, activeRuns, lastGrant } = await import('../lib/research/store')
  const session = 'two'
  const task = await plan(session, examples[1], 500_000)
  const get = () => load(session, task.id)!
  const [buyer, merchant, payer, receiver] = await Promise.all(
    Array.from({ length: 4 }, async () => (await generateKeyPairSigner()).address),
  )
  const source = await tokenAccount(buyer)
  const destination = await tokenAccount(merchant)
  let approved = false
  let submissions = 0
  let ready = false
  let wrongFee = false
  const ix = (type: string, info: object) => ({
    programId: TOKEN_PROGRAM_ADDRESS,
    parsed: { type, info },
  })
  const transfer = (to: string, amount: number) =>
    ix('transferChecked', {
      mint: USDC,
      source,
      destination: to,
      authority: task.delegate,
      tokenAmount: { amount: String(amount) },
    })
  const result = (result: unknown) => Response.json({ result })
  t.mock.method(globalThis, 'fetch', async (_url: string, opts: RequestInit) => {
    const { method, params } = JSON.parse(String(opts.body))
    switch (method) {
      case 'getAccountInfo':
        return result({
          value: {
            data: {
              parsed: {
                info: {
                  mint: USDC,
                  owner: params[0] === source ? buyer : merchant,
                  tokenAmount: { amount: '2500000' },
                  delegate: approved ? task.delegate : undefined,
                  delegatedAmount: { amount: '300000' },
                },
              },
            },
          },
        })
      case 'getLatestBlockhash':
        return result({
          value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 123 },
        })
      case 'getTransaction': {
        const { run } = get()
        const step = run.steps[submissions - 1]
        const approving = run.state === 'approving'
        const revoking = run.state === 'revoking'
        const id = approving ? run.approvalId : revoking ? run.revokeId : step.id
        const operations = approving
          ? [
              ix('approveChecked', {
                source,
                mint: USDC,
                delegate: task.delegate,
                owner: buyer,
                tokenAmount: { amount: '300000' },
              }),
            ]
          : revoking
            ? [ix('revoke', { source, owner: buyer })]
            : [transfer(destination, step.price), transfer(receiver, wrongFee ? 11000 : 10000)]
        return result({
          meta: { err: null },
          transaction: {
            message: {
              accountKeys: [
                { pubkey: approving || revoking ? buyer : task.delegate, signer: true },
              ],
              instructions: [{ programId: MEMO, parsed: 'refill-' + id }, ...operations],
            },
          },
        })
      }
      case 'relayer_getCapabilities':
        return result({
          [NETWORK]: {
            feePayer: payer,
            tokens: [{ mint: USDC, feeReceiverTokenAccount: receiver }],
          },
        })
      case 'relayer_estimateSolanaTransaction':
        return result({ success: true, requiredPaymentAmount: '10000', context: 'quote' })
      case 'relayer_sendSolanaTransaction':
        assert.equal(get().run.state, 'sending')
        assert.ok(!JSON.stringify(params).includes(examples[1]))
        return result('task' + ++submissions)
      case 'relayer_getStatus':
        return result({
          status: 200,
          receipt: ready ? { transactionHash: 'tx' + submissions } : undefined,
        })
      default:
        throw new Error('Unexpected method ' + method)
    }
  })
  const approval = await prepare(get(), buyer, merchant, false)
  assert.ok(approval)
  assert.equal(submissions, 0)
  const signature = 'a'.repeat(88)
  submitSignature(get(), approval.id, signature)
  submitSignature(get(), approval.id, signature)
  assert.equal(lastGrant(session), task.id)
  await advance(get())
  assert.equal(get().run.state, 'working')
  approved = true
  await Promise.allSettled([advance(get()), advance(get())])
  assert.equal(submissions, 1)
  await advance(get())
  assert.equal(get().run.steps[0].result, undefined)
  ready = true
  await advance(get())
  assert.match(get().run.steps[0].result!, /Bought 120 JUP/)
  await advance(get())
  assert.equal(submissions, 2)
  const { checkReceipt } = await import('../lib/solana/receipt')
  wrongFee = true
  assert.equal(
    await checkReceipt(
      {
        action: 'buy',
        id: task.steps[1].id,
        buyer,
        merchant,
        delegate: task.delegate,
        automated: 1,
      },
      'tx2',
      { price: 50000n, fee: 10000n, receiver },
    ),
    'invalid',
  )
  wrongFee = false
  await advance(get())
  assert.equal(get().run.state, 'done')
  assert.equal(spent(get().run), 220000)
  assert.match(get().run.report!, /68.5%/)
  assert.match(get().run.steps[1].result!, /540.40/)
  assert.equal(activeRuns().length, 0)
  const revoke = await prepare(get(), buyer, merchant, true)
  assert.ok(revoke)
  submitSignature(get(), revoke.id, 'b'.repeat(88))
  await advance(get())
  assert.equal(get().run.state, 'revoked')
  assert.equal(lastGrant(session), undefined)
  assert.equal(submissions, 2)
})
