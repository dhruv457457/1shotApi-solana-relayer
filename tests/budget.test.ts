import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPairSigner } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { USDC, MEMO, tokenAccount } from '../lib/solana/devnet'
import { DEVNET } from '../lib/swap/config'
process.env.REFILL_DB = ':memory:'
delete process.env.NEXT_PUBLIC_MERCHANT_ADDRESS

const policy = {
  amount: 5_000_000,
  hours: 8,
  swaps: true,
  credits: true,
  auto: false,
  research: true,
}

test('shared budget validates settings, scope, amount, merchant and session', async () => {
  const { validatePolicy, requireAccess, reserve } = await import('../lib/budget')
  const db = await import('../lib/database')
  for (const patch of [
    { amount: 3_000_000 },
    { hours: 0 },
    { amount: 1_000_000 },
    { auto: true, credits: false },
    { swaps: 1 },
  ])
    assert.throws(() => validatePolicy({ ...policy, ...patch } as typeof policy))
  const session = db.openSession()
  const order = {
    id: 'initial',
    buyer: 'owner',
    delegate: 'agent',
    merchant: 'merchant',
    action: 'approve' as const,
  }
  db.createOrder(session, order, false, policy)
  assert.equal(db.budget(session), undefined)
  db.attachReceipt(session, order.id, 'signature')
  db.settle(db.pending(session)!, 'signature')
  assert.equal(db.dashboard(session).active, false)
  assert.equal(db.budget(session)?.remaining, 5000000)
  assert.throws(() => requireAccess(session, order.id, 'auto', 'owner', 'merchant', 1n))
  assert.throws(() => requireAccess(session, order.id, 'credits', 'owner', 'other', 1n))
  assert.throws(() => requireAccess('other', order.id, 'research', 'owner', 'merchant', 1n))
  assert.throws(() => requireAccess(session, order.id, 'swaps', 'owner', 'other', 1n))
  const take = (request: string, units: bigint, work = () => {}) =>
    reserve(session, order.id, 'research', { ...order, id: request }, units, work)
  assert.throws(() =>
    take('failed', 100n, () => {
      throw Error('stale job')
    }),
  )
  take('first', 4999999n)
  assert.equal(db.budget(session)?.remaining, 1)
  assert.throws(() => take('first', 1n))
  assert.throws(() => take('second', 2n))
  db.pause(session)
  assert.throws(() => take('third', 1n), /paused/)
  db.db.prepare('UPDATE budgets SET expires=0,paused=0 WHERE id=?').run(order.id)
  assert.throws(() => take('expired', 1n), /expired/)
})

test('wallet receipt binds the selected cap, research reuses it, revocation invalidates it', async (t) => {
  const db = await import('../lib/database')
  const { prepareWalletOrder } = await import('../lib/orders')
  const { checkRefill } = await import('../lib/agent')
  const { resume } = await import('../lib/budget')
  const { plan } = await import('../lib/research/planner')
  const { load } = await import('../lib/research/store')
  const { prepare } = await import('../lib/research/permissions')
  const session = db.openSession()
  const buyer = (await generateKeyPairSigner()).address
  const merchant = (await generateKeyPairSigner()).address
  const source = await tokenAccount(buyer)
  const result = (result: unknown) => Response.json({ result })
  let amount = 1_000_000
  t.mock.method(globalThis, 'fetch', async (_: string, opts: RequestInit) => {
    const { method, params } = JSON.parse(String(opts.body))
    if (method === 'getGenesisHash') return result(DEVNET)
    if (method === 'getLatestBlockhash')
      return result({
        value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 42 },
      })
    if (method === 'getAccountInfo')
      return result({
        value: {
          data: {
            parsed: {
              info: {
                owner: params[0] === source ? buyer : merchant,
                mint: USDC,
                tokenAmount: { amount: '10000000' },
                delegate: db.budget(session)?.delegate,
                delegatedAmount: { amount: '5000000' },
              },
            },
          },
        },
      })
    if (method !== 'getTransaction') throw Error('No live submissions')
    const order = db.pending(session)!
    const type = order.action === 'approve' ? 'approveChecked' : 'revoke'
    return result({
      meta: { err: null },
      transaction: {
        message: {
          accountKeys: [{ pubkey: buyer, signer: true }],
          instructions: [
            { programId: MEMO, parsed: 'refill-' + order.id },
            {
              programId: TOKEN_PROGRAM_ADDRESS,
              parsed: {
                type,
                info: {
                  owner: buyer,
                  source,
                  mint: USDC,
                  delegate: order.delegate,
                  tokenAmount: { amount: String(amount) },
                },
              },
            },
          ],
        },
      },
    })
  })
  async function submit(kind: 'approve' | 'revoke', sig: string) {
    const tx = await prepareWalletOrder(session, { kind, merchant, buyer, policy })
    assert.ok(tx.message)
    db.attachReceipt(session, tx.id, sig)
    await checkRefill(session, 'agent')
    return tx.id
  }
  await submit('approve', 'wrong-amount')
  assert.equal(db.budget(session), undefined)
  amount = policy.amount
  const id = await submit('approve', 'matched')
  assert.equal(db.budget(session)?.id, id)
  const delegate = db.budget(session)!.delegate
  db.pause(session)
  await resume(session, id)
  assert.equal(db.budget(session)?.paused, false)
  await plan(session, 'research wallet value', 1_000_000)
  assert.equal(await prepare(load(session)!, buyer, merchant, false), null)
  assert.equal(load(session)?.run.budgetId, id)
  assert.equal(load(session)?.run.delegate, delegate)
  assert.equal(load(session)?.run.state, 'working')
  await submit('revoke', 'revoked')
  assert.equal(db.budget(session), undefined)
  assert.equal(db.dashboard(session).owner, null)
})
