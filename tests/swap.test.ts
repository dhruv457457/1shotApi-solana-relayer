import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSigner, getAddressEncoder, address, getBase58Decoder } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { USDC, MEMO, tokenAccount } from '../lib/solana/devnet'
import { destination, swapInstruction } from '../lib/swap/transaction'
import { pools, DEVNET, INPUT, CPMM, WSOL } from '../lib/swap/config'
import { immediate } from '../lib/swap/strategy'
import { NETWORK } from '../lib/config'

process.env.REFILL_DB = ':memory:'

test('the fixed-input instruction pins the market, receiver and minimum output', async () => {
  const signer = await generateKeyPairSigner()
  const buyer = await generateKeyPairSigner()
  const target = await destination(buyer.address)
  const source = await tokenAccount(buyer.address)
  const build = (minimum: bigint) =>
    swapInstruction(pools[0], signer.address, source, target, minimum)
  const ix = build(54321n)
  assert.equal(ix.programAddress, CPMM)
  assert.equal(ix.accounts![4].address, source)
  assert.equal(ix.accounts![5].address, target)
  assert.equal(Buffer.from(ix.data!).readBigUInt64LE(8), INPUT)
  assert.equal(Buffer.from(ix.data!).readBigUInt64LE(16), 54321n)
  assert.throws(() => build(0n))
})

test('the worker waits, compares both routes, spends once and checks the wallet receipt', async (t) => {
  const { read, start, save } = await import('../lib/swap/store')
  const { preview, prepare, register, tick, stop, verifySwap } = await import('../lib/swap/agent')
  const [buyer, payer, receiver] = await Promise.all(
    Array.from({ length: 3 }, async () => (await generateKeyPairSigner()).address),
  )
  const target = await destination(buyer)
  const source = await tokenAccount(buyer)
  let session = 'swap-test'
  let shared = false
  const row = () => read(session)!
  let delegate = ''
  let claimed = false
  let minOutput = 20000000
  let cycles = 1
  let submitted = 0
  let cost = 10000
  let genesis = DEVNET
  const result = (value: unknown) => Response.json({ result: value })
  const ix = (type: string, info: object) => ({
    programId: TOKEN_PROGRAM_ADDRESS,
    parsed: { type, info },
  })
  const amount = (units: number) => ({ amount: String(units) })
  const fee = () =>
    ix('transferChecked', {
      authority: delegate,
      source,
      mint: USDC,
      destination: receiver,
      tokenAmount: amount(cost),
    })
  const tokenBalances = (usdc: number, wsol: number) => [
    { accountIndex: 3, mint: USDC, owner: buyer, uiTokenAmount: amount(usdc) },
    { accountIndex: 4, mint: WSOL, owner: buyer, uiTokenAmount: amount(wsol) },
  ]
  function receipt() {
    return {
      meta: {
        err: null,
        preTokenBalances: tokenBalances(2000000, 0),
        postTokenBalances: tokenBalances(1890000, minOutput),
      },
      transaction: {
        message: {
          accountKeys: [payer, delegate, pools[1].id, source, target].map((pubkey, i) => ({
            pubkey,
            signer: i < 2,
          })),
          instructions: [
            { programId: CPMM },
            {
              programId: MEMO,
              parsed: 'refill-' + row().swap.id + (submitted > 1 ? '-' + submitted : ''),
            },
            fee(),
          ],
        },
      },
    }
  }
  const encode = (key: string) => Buffer.from(getAddressEncoder().encode(address(key)))
  t.mock.method(globalThis, 'fetch', async (_url: string, opts: RequestInit) => {
    const { method, params } = JSON.parse(String(opts.body))
    switch (method) {
      case 'getGenesisHash':
        return result(genesis)
      case 'getAccountInfo': {
        const isOutput = params[0] === target
        return result({
          value: {
            owner: TOKEN_PROGRAM_ADDRESS,
            data: {
              parsed: {
                info: {
                  owner: buyer,
                  mint: isOutput ? WSOL : USDC,
                  tokenAmount: amount(isOutput ? 0 : 2000000),
                  delegate: claimed ? delegate : undefined,
                  delegatedAmount: amount(shared ? 1_000_000 : 110000 * (cycles - submitted)),
                },
              },
            },
          },
        })
      }
      case 'getLatestBlockhash':
        return result({
          value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 100 },
        })
      case 'relayer_getCapabilities':
        return result({
          [NETWORK]: {
            feePayer: payer,
            tokens: [{ mint: USDC, feeReceiverTokenAccount: receiver }],
          },
        })
      case 'simulateTransaction': {
        const wire = Buffer.from(params[0], 'base64')
        const pool = wire.includes(encode(pools[0].id)) ? pools[0] : pools[1]
        assert.ok(wire.includes(encode(target)))
        if (!claimed) {
          const offset = wire.indexOf(encode(buyer))
          const start = 1 + 64 * wire[0] + 5
          const last = start + 32 * wire[0]
          for (let i = start; i < last; i += 32) {
            const key = getBase58Decoder().decode(wire.subarray(i, i + 32))
            if (key !== buyer && key !== payer) delegate = key
          }
          assert.ok(offset >= 0)
        }
        return result({
          value: {
            err: null,
            innerInstructions: [
              {
                instructions: [
                  ix('transferChecked', {
                    mint: USDC,
                    source,
                    destination: pool.input,
                    authority: delegate,
                    tokenAmount: amount(100000),
                  }),
                  ix('transferChecked', {
                    mint: WSOL,
                    source: pool.output,
                    destination: target,
                    tokenAmount: amount(pool === pools[1] ? minOutput : 10000000),
                  }),
                ],
              },
            ],
          },
        })
      }
      case 'relayer_estimateSolanaTransaction':
        return result({ success: true, requiredPaymentAmount: String(cost), context: 'context' })
      case 'relayer_sendSolanaTransaction': {
        const wire = Buffer.from(params.transaction, 'base64')
        assert.equal(wire[0], 2)
        assert.ok(wire.subarray(1, 65).every((n) => n === 0))
        assert.ok(wire.subarray(65, 129).some((n) => n !== 0))
        assert.equal(row().swap.state, 'sending')
        if (submitted + 1 < cycles) assert.ok(row().seed)
        else assert.equal(row().seed, null)
        if (submitted > 0)
          assert.ok(wire.includes(Buffer.from('refill-' + row().swap.id + '-' + (submitted + 1))))
        assert.ok(wire.includes(encode(pools[1].id)))
        assert.equal(params.chainId, NETWORK)
        submitted++
        return result('job')
      }
      case 'relayer_getStatus':
        return result({
          status: 200,
          receipt: { transactionHash: 'confirmed' + row().swap.id + submitted },
        })
      case 'getTransaction': {
        if (params[0].startsWith('confirmed')) return result(receipt())
        return result({
          meta: { err: null },
          transaction: {
            message: {
              accountKeys: [{ pubkey: buyer, signer: true }],
              instructions: [
                { programId: MEMO, parsed: 'refill-' + row().swap.id },
                ix('approveChecked', {
                  source,
                  mint: USDC,
                  owner: buyer,
                  delegate,
                  tokenAmount: amount(110000 * cycles),
                }),
              ],
            },
          },
        })
      }
      default:
        throw new Error('Unexpected RPC ' + method)
    }
  })
  genesis = 'wrong'
  await assert.rejects(preview(session, buyer, immediate), /Devnet/)
  genesis = DEVNET
  cost = 20001
  await assert.rejects(preview(session, buyer, immediate), /fee exceeds/)
  cost = 10000
  const s = await preview(session, buyer, { ...immediate, delay: 2, condition: 'more', percent: 5 })
  assert.equal(s.delegate, delegate)
  assert.equal(s.minimum, '21000000')
  assert.equal(s.routes.length, 2)
  assert.equal(read('other'), undefined)
  assert.equal(submitted, 0)
  const expired = row()
  expired.swap.expires = Date.now() - 1
  await assert.rejects(prepare(expired, false), /Preview expired/)
  const offer = await prepare(row(), false)
  assert.ok(offer)
  claimed = true
  register(row(), offer.id, 'a'.repeat(88))
  await tick(row())
  const pending = row()
  assert.equal(pending.swap.state, 'watching')
  await tick(row())
  assert.equal(submitted, 0)
  minOutput = 21500000
  await tick(row())
  assert.equal(submitted, 0, 'Even an improved quote must wait for the delay')
  assert.equal(pending.swap.expires - pending.swap.notBefore!, 8 * 60000)
  pending.swap.notBefore = Date.now()
  save(pending)
  minOutput = 20000000
  await tick(row())
  assert.equal(submitted, 0, 'After the delay the minimum still applies')
  minOutput = 21500000
  await Promise.allSettled([tick(row()), tick(row())])
  assert.equal(submitted, 1)
  assert.equal(row().swap.state, 'confirming')
  await tick(row())
  assert.equal(row().swap.output, '21500000')
  assert.equal(row().swap.state, 'done')
  minOutput = 19000000
  await assert.rejects(verifySwap(row().swap, receipt()), /amounts/)
  assert.throws(() => save(pending), /updated/)
  claimed = false
  cycles = 3
  submitted = 0
  await assert.rejects(preview(session, buyer, { ...immediate, maxFee: 9000 }), /cap/)
  const recurring = await preview(session, buyer, {
    ...immediate,
    cycles,
    interval: 2,
    maxFee: 15000,
  })
  const approval = await prepare(row(), false)
  assert.ok(approval)
  claimed = true
  register(row(), recurring.id, 'b'.repeat(88))
  await tick(row())
  const { agentActivity } = await import('../lib/database')
  const previous = agentActivity(session).spent
  for (let index = 1; index <= cycles; index++) {
    if (index > 1) {
      await tick(row())
      assert.equal(submitted, index - 1, 'wait for interval')
      const due = row()
      due.swap.notBefore = Date.now()
      save(due)
    }
    await tick(row())
    assert.equal(row().swap.state, 'confirming', row().swap.error)
    assert.equal(agentActivity(session).spent, previous + (index - 1) * 110000)
    await tick(row())
    const { spent, receipts } = agentActivity(session)
    assert.equal(spent, previous + index * 110000)
    const event = receipts[0]
    assert.equal(event.label, 'Swap ' + index + ' of 3')
    assert.equal(event.fee, 10000)
    assert.equal(event.swap?.next, index === cycles ? undefined : row().swap.notBefore)
    assert.equal(row().swap.fills?.length, index, row().swap.error)
    assert.equal(row().swap.state, index === cycles ? 'done' : 'watching')
  }
  assert.equal(row().seed, null)
  assert.equal(submitted, 3)
  const next = { ...pending.swap, id: 'cancel', state: 'review' as const }
  start(session, next, new Uint8Array(32))
  const cancelled = row()
  cancelled.swap.state = 'watching'
  save(cancelled)
  stop(row())
  assert.equal(row().seed, null)
  assert.equal(row().swap.state, 'stopped')
  await tick(row())
  assert.equal(submitted, 3)

  // Two distinct plans can reuse one permission. The worker never copies its secret into swaps.
  const db = await import('../lib/database')
  const { createKeyPairSignerFromPrivateKeyBytes } = await import('@solana/kit')
  session = db.openSession()
  delegate = (await createKeyPairSignerFromPrivateKeyBytes(db.user(session)!.seed)).address
  db.createOrder(
    session,
    { id: 'budget', buyer, merchant: buyer, delegate, action: 'approve' },
    false,
    { amount: 1_000_000, hours: 1, swaps: true, research: false, credits: false, auto: false },
  )
  db.attachReceipt(session, 'budget', 'approval')
  db.settle(db.pending(session)!, 'approval')
  shared = true
  cycles = 1
  for (const left of [890000, 780000]) {
    submitted = 0
    const plan = await preview(session, buyer, immediate)
    assert.equal(plan.delegate, delegate)
    assert.equal(plan.budgetId, 'budget')
    assert.equal(await prepare(row(), false), null)
    assert.equal(row().swap.state, 'watching')
    assert.equal(row().seed, null)
    await tick(row())
    await tick(row())
    assert.equal(row().swap.state, 'done', row().swap.error)
    assert.equal(db.budget(session)?.remaining, left)
    const history = db.agentActivity(session)
    assert.equal(history.spent, 1000000 - left)
    assert.equal(history.receipts[0].remaining, left)
    assert.equal(history.receipts[0].swap?.nativeSpent, 0)
  }
  await preview(session, buyer, immediate)
  await prepare(row(), false)
  db.pause(session)
  await tick(row())
  assert.equal(submitted, 1)
  assert.equal(db.budget(session)?.remaining, 780000)
})
