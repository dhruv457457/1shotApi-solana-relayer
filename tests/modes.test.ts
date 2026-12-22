import assert from 'node:assert/strict'
import test from 'node:test'
import {
  generateKeyPairSigner,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  blockhash,
  signBytes,
} from '@solana/kit'
import {
  immediate,
  inputUnits,
  inputLabel,
  parseAmount,
  validateStrategy,
} from '../lib/swap/strategy'
import { interpret, splitTasks } from '../lib/swap/chat'
import { DEVNET, pools } from '../lib/swap/config'
import { swapInstruction } from '../lib/swap/transaction'
import type { Swap } from '../lib/swap/state'
import { transactionMessage } from '../lib/solana/transaction'

process.env.REFILL_DB = ':memory:'

test('USDC sizes stay exact from chat to Raydium instruction, also in recurring plans', async () => {
  for (const [prompt, units] of [
    ['Swap 1 USDC now', 1000000],
    ['Swap 0.123456 USDC for WSOL', 123456],
    ['Swap 0.25 USDC every two minutes, three times', 250000],
    ['Swap .001 USDC if SOL drops 3% with max fee 0.015 USDC', 1000],
  ] as const) {
    const parsed = interpret(prompt)
    assert.equal(parsed.kind, 'plan', prompt)
    const amount = inputUnits(parsed.plan)
    assert.equal(amount, BigInt(units))
    assert.equal(parseAmount(inputLabel(parsed.plan)), units)
    const key = (await generateKeyPairSigner()).address
    const tx = swapInstruction(pools[0], key, key, key, 123n, amount)
    assert.equal(Buffer.from(tx.data!).readBigUInt64LE(8), amount)
  }
  assert.equal(
    splitTasks('Swap 0.2 USDC every 2 minutes 3 times and show my wallet activity')?.plan.amount,
    200000,
  )
  assert.equal(interpret('Swap 0.1 USDC 2 USDC').kind, 'error')
  for (const invalid of [
    '0',
    '0.0000001',
    '-1',
    '1e4',
    '0.2.5',
    '1,000',
    '9007199254740992',
    'NaN',
  ]) {
    assert.throws(() => parseAmount(invalid))
    assert.notEqual(interpret('swap ' + invalid + ' USDC now').kind, 'plan')
  }
  for (const amount of [NaN, 0, -1, 2.1, Number.MAX_SAFE_INTEGER])
    assert.throws(() => validateStrategy({ ...immediate, amount }))
})

function sample(id: string): Swap {
  return {
    id,
    mode: 'autonomous',
    buyer: 'owner',
    delegate: 'agent',
    budgetId: 'test',
    target: 'token',
    state: 'review',
    plan: { ...immediate, amount: 250000, cycles: 2, interval: 2 },
    quotedAt: 0,
    routes: [],
    minimum: '1',
    fee: '10000',
    expires: Date.now() + 60000,
  }
}

test('strategy IDs survive new previews, isolate sessions, reserve all legs and stop individually', async () => {
  const { read, start, snapshot, save, jobs } = await import('../lib/swap/store')
  const { scheduled } = await import('../lib/database')
  const { stop } = await import('../lib/swap/agent')
  const owner = 'multi'
  for (const id of ['first', 'second']) {
    start(owner, sample(id), null)
    const row = read(owner, id)!
    row.swap.state = 'watching'
    save(row)
  }
  start(owner, sample('draft'), null)
  start(owner, sample('updated'), null)
  assert.equal(read(owner, 'draft'), undefined)
  assert.equal(read('someone-else', 'first'), undefined)
  assert.equal(snapshot(owner).strategies.length, 2)
  assert.equal(scheduled('test'), 1040000)
  const first = read(owner, 'first')!
  first.swap.state = 'sending'
  save(first)
  assert.equal(scheduled('test'), 780000)
  assert.throws(() => stop(first))
  const stale = read(owner, 'second')!
  stop(read(owner, 'second')!)
  assert.throws(() => save(stale))
  assert.deepEqual(
    jobs().map((row) => row.id),
    ['first'],
  )
  assert.equal(scheduled('test'), 260000)
})

test('a different wallet signature cannot replace the owner on a manual swap', async () => {
  const { db } = await import('../lib/database')
  const { read, start } = await import('../lib/swap/store')
  const { submitManual } = await import('../lib/swap/manual')
  const buyer = await generateKeyPairSigner()
  const wrong = await generateKeyPairSigner()
  const tx = transactionMessage(
    buyer.address,
    { blockhash: blockhash('11111111111111111111111111111111'), lastValidBlockHeight: 100n },
    'manual',
    [],
  )
  const s: Swap = {
    ...sample('manual'),
    mode: 'standard',
    buyer: buyer.address,
    delegate: buyer.address,
    budgetId: undefined,
    plan: immediate,
  }
  start('direct', s, null)
  db.prepare('INSERT INTO swap_messages VALUES(?,?,?,?,?)').run(
    s.id,
    'draft',
    getBase64EncodedWireTransaction(tx),
    '',
    Date.now() + 20000,
  )
  const signature = getBase58Decoder().decode(
    await signBytes(wrong.keyPair.privateKey, tx.messageBytes),
  )
  await assert.rejects(submitManual(read('direct', s.id)!, 'draft', signature), /signature/)
  assert.equal(read('direct', s.id)?.swap.state, 'review')
})

test('shared budget protects other schedules and releases cancelled legs', async () => {
  const db = await import('../lib/database')
  const { authorizeStrategy } = await import('../lib/1shot/delegation')
  const { read, start } = await import('../lib/swap/store')
  const { order, stop } = await import('../lib/swap/agent')
  const { reserve } = await import('../lib/budget')
  const session = db.openSession()
  const grant = {
    id: 'shared',
    buyer: 'owner',
    merchant: 'merchant',
    delegate: 'agent',
    action: 'approve' as const,
  }
  db.createOrder(session, grant, false, {
    amount: 1000000,
    hours: 1,
    swaps: true,
    credits: false,
    auto: false,
    research: true,
  })
  db.attachReceipt(session, grant.id, 'approval')
  db.settle(db.pending(session)!, 'approval')
  const info = {
    mint: 'test',
    owner: grant.buyer,
    delegate: grant.delegate,
    tokenAmount: { amount: '1000000' },
    delegatedAmount: { amount: '1000000' },
  }
  async function begin(id: string) {
    const plan = { ...sample(id), budgetId: grant.id }
    start(session, plan, null)
    return authorizeStrategy(read(session, id)!, order(plan), info, false)
  }
  await begin('a')
  assert.equal(db.budget(session)?.scheduled, 520000)
  await assert.rejects(begin('b'), /reserve/)
  assert.throws(
    () => reserve(session, grant.id, 'research', { ...grant, id: 'extra' }, 500000n, () => {}),
    /committed/,
  )
  assert.equal(db.budget(session)?.remaining, 1000000)
  stop(read(session, 'a')!)
  await begin('c')
  assert.equal(db.budget(session)?.scheduled, 520000)
})

test('owner-signed swaps broadcast only once via the selected provider and survive a receipt outage', async (t) => {
  const { db } = await import('../lib/database')
  const { read, start } = await import('../lib/swap/store')
  const { submitManual } = await import('../lib/swap/manual')
  const { tick } = await import('../lib/swap/agent')
  const buyer = await generateKeyPairSigner()
  for (const mode of ['standard', 'relayer'] as const) {
    const tx = transactionMessage(
      buyer.address,
      { blockhash: blockhash('11111111111111111111111111111111'), lastValidBlockHeight: 100n },
      mode,
      [],
    )
    const signature = getBase58Decoder().decode(
      await signBytes(buyer.keyPair.privateKey, tx.messageBytes),
    )
    const calls: string[] = []
    const mock = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      const { method, params } = JSON.parse(init.body as string)
      calls.push(method)
      if (method === 'getGenesisHash') return Response.json({ result: DEVNET })
      if (method === 'sendTransaction') return Response.json({ result: signature })
      if (method === 'relayer_sendSolanaTransaction') {
        assert.equal(params.context, 'test-context')
        return Response.json({ result: 'test-task' })
      }
      throw new Error('temporary read failure')
    })
    const swap: Swap = {
      ...sample(mode),
      mode,
      buyer: buyer.address,
      delegate: buyer.address,
      budgetId: undefined,
      plan: immediate,
    }
    start(mode, swap, null)
    db.prepare('INSERT INTO swap_messages VALUES(?,?,?,?,?)').run(
      mode,
      'draft',
      getBase64EncodedWireTransaction(tx),
      'test-context',
      Date.now() + 20000,
    )
    const current = () => read(mode, mode)!
    await assert.rejects(submitManual(current(), 'expired-draft', signature), /Refresh/)
    await submitManual(current(), 'draft', signature)
    assert.equal(current().swap.state, 'confirming')
    await assert.rejects(submitManual(current(), 'draft', signature))
    await tick(current())
    assert.equal(current().swap.state, 'confirming')
    assert.deepEqual(
      calls,
      mode === 'standard'
        ? ['getGenesisHash', 'sendTransaction', 'getTransaction']
        : ['getGenesisHash', 'relayer_sendSolanaTransaction', 'relayer_getStatus'],
    )
    mock.mock.restore()
  }
})
