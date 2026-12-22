import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPairSigner, blockhash } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { tokenAccount, MEMO, USDC } from '../lib/solana/devnet'
import { transactionMessage, buildCreditPurchase } from '../lib/solana/transaction'
import {
  CREDIT_PRICE,
  MAX_FEE,
  NETWORK,
  REFILL_THRESHOLD,
  CREDITS_PER_PACK,
  formatUsdc,
} from '../lib/config'
import { checkReceipt } from '../lib/solana/receipt'
import type { Order } from '@/types/type'

process.env.REFILL_DB = ':memory:'

test('the allowance and fee cap use six-decimal USDC amounts', async () => {
  const order = await makeOrder()
  await assert.rejects(buildCreditPurchase({ ...order, action: 'approve' }), /Missing approval/)
  const approval = await buildCreditPurchase({ ...order, action: 'approve', allowance: 5_000_000n })

  assert.equal(Buffer.from(approval.data).readBigUInt64LE(1), 5_000_000n)
  assert.equal(formatUsdc(5_000_000n), '5')
  assert.equal(formatUsdc(MAX_FEE), '0.05')
  assert.equal(formatUsdc(1n), '0.000001')
})

test('the quote must fit both the fee cap and the available spending limit', async () => {
  const { checkFee } = await import('../lib/orders')
  const limit = CREDIT_PRICE + MAX_FEE

  assert.doesNotThrow(() => checkFee(MAX_FEE, limit))
  assert.throws(() => checkFee(0n, limit), /Fee outside/)
  assert.throws(() => checkFee(MAX_FEE + 1n, 5_000_000n), /Fee outside/)
  assert.throws(() => checkFee(MAX_FEE, limit - 1n), /cannot cover/)
})

test('wallet and agent payment messages use exactly 1 USDC', async () => {
  const order = await makeOrder()
  const payment = await buildCreditPurchase(order)
  assert.equal(Buffer.from(payment.data).readBigUInt64LE(1), CREDIT_PRICE)
  assert.equal(CREDIT_PRICE, 1_000_000n)
  const tx = transactionMessage(
    order.buyer,
    {
      blockhash: blockhash('11111111111111111111111111111111'),
      lastValidBlockHeight: 123n,
    },
    order.id,
    [payment],
  )
  assert.ok(tx.messageBytes.length < 1232)
  assert.ok(Buffer.from(tx.messageBytes).includes('refill-' + order.id))
  const automated = await buildCreditPurchase(order, true)
  assert.equal(automated.accounts[3].address, order.delegate)
  assert.equal(automated.accounts[0].address, payment.accounts[0].address)
})

async function makeOrder(): Promise<Order> {
  const [buyer, merchant, delegate] = await Promise.all([
    generateKeyPairSigner(),
    generateKeyPairSigner(),
    generateKeyPairSigner(),
  ])
  return {
    id: crypto.randomUUID(),
    action: 'buy',
    buyer: buyer.address,
    merchant: merchant.address,
    delegate: delegate.address,
  }
}

test('credits are isolated, cannot go negative and a receipt settles once', async () => {
  const db = await import('../lib/database')
  const session = db.openSession()
  const other = db.openSession()
  for (let i = 0; i < 4; i++) db.spendCredit(session)
  assert.throws(() => db.spendCredit(session))
  const order = await makeOrder()
  db.createOrder(session, order)
  assert.throws(() => db.attachReceipt(other, order.id, 'signature'))
  db.attachReceipt(session, order.id, 'signature')
  const row = db.pending(session)!
  db.settle(row, 'signature')
  db.settle(row, 'signature')
  assert.equal(db.dashboard(session).balance, 10)
  assert.equal(db.dashboard(other).balance, 4)
  assert.equal(db.dashboard(session).entries.filter((e) => e.delta === 10).length, 1)
})

test('reject wrong amount, recipient, signer, order memo or failed transaction', async (t) => {
  const db = await import('../lib/database')
  const session = db.openSession()
  const order = await makeOrder()
  db.createOrder(session, order)
  db.attachReceipt(session, order.id, 'signature2')
  const saved = db.pending(session)!
  const info = {
    mint: USDC,
    source: await tokenAccount(order.buyer),
    destination: await tokenAccount(order.merchant),
    authority: order.buyer,
    tokenAmount: { amount: '1000000' },
  }
  const receipt = {
    meta: { err: null as string | null },
    transaction: {
      message: {
        accountKeys: [{ pubkey: order.buyer, signer: true }],
        instructions: [
          { programId: MEMO, parsed: 'refill-' + order.id },
          { programId: TOKEN_PROGRAM_ADDRESS, parsed: { type: 'transferChecked', info } },
        ],
      },
    },
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ result: receipt }))
  const verify = () => checkReceipt(saved, 'signature2')
  assert.equal(await verify(), 'confirmed')
  info.tokenAmount.amount = '100000'
  assert.equal(await verify(), 'invalid')
  info.tokenAmount.amount = '1000000'
  const destination = info.destination
  info.destination = info.source
  assert.equal(await verify(), 'invalid')
  info.destination = destination
  receipt.transaction.message.accountKeys[0].signer = false
  assert.equal(await verify(), 'invalid')
  receipt.transaction.message.accountKeys[0].signer = true
  receipt.meta.err = 'failure'
  assert.equal(await verify(), 'invalid')
  receipt.meta.err = null
  assert.equal(await checkReceipt({ ...saved, id: 'other' }, 'signature2'), 'invalid')
})

test('agent signs the delegated transfer, leaves 1Shot its slot, and waits for confirmation', async (t) => {
  const db = await import('../lib/database')
  const { checkRefill } = await import('../lib/agent')
  const { createKeyPairSignerFromPrivateKeyBytes } = await import('@solana/kit')
  const id = db.openSession()
  const delegate = await createKeyPairSignerFromPrivateKeyBytes(db.user(id)!.seed)
  const order = await makeOrder()
  db.createOrder(id, { ...order, action: 'approve', delegate: delegate.address }, false, {
    amount: 5_000_000,
    hours: 24,
    swaps: false,
    research: false,
    credits: true,
    auto: true,
  })
  db.attachReceipt(id, order.id, 'approval')
  db.settle(db.pending(id)!, 'approval')
  const feePayer = (await generateKeyPairSigner()).address
  const receiver = (await generateKeyPairSigner()).address
  let submissions = 0
  const source = await tokenAccount(order.buyer)
  const destination = await tokenAccount(order.merchant)
  t.mock.method(globalThis, 'fetch', async (_url: string, opts: RequestInit) => {
    const { method, params } = JSON.parse(String(opts.body))
    switch (method) {
      case 'getGenesisHash':
        return Response.json({ result: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' })
      case 'getAccountInfo':
        return Response.json({
          result: {
            value: {
              data: {
                parsed: {
                  info: {
                    owner: order.buyer,
                    mint: USDC,
                    tokenAmount: { amount: '4000000' },
                    delegate: delegate.address,
                    delegatedAmount: { amount: '3000000' },
                  },
                },
              },
            },
          },
        })
      case 'getLatestBlockhash':
        return Response.json({
          result: {
            value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 123 },
          },
        })
      case 'relayer_getCapabilities':
        assert.deepEqual(params, [NETWORK])
        return Response.json({
          result: {
            'solana:devnet': {
              feePayer,
              tokens: [{ mint: USDC, feeReceiverTokenAccount: receiver }],
            },
          },
        })
      case 'relayer_estimateSolanaTransaction':
        assert.equal(params.chainId, NETWORK)
        return Response.json({
          result: { success: true, requiredPaymentAmount: '10000', context: 'quote' },
        })
      case 'relayer_sendSolanaTransaction': {
        assert.equal(params.chainId, NETWORK)
        assert.equal(db.pending(id)?.state, 'sending')
        const wire = Buffer.from(params.transaction, 'base64')
        assert.equal(wire[0], 2)
        assert.ok(wire.subarray(1, 65).every((byte) => byte === 0))
        assert.ok(wire.subarray(65, 129).some((byte) => byte !== 0))
        assert.equal(params.context, 'quote')
        submissions++
        return Response.json({ result: 'task' })
      }
      case 'relayer_getStatus':
        assert.equal(params.id, 'task')
        return Response.json({ result: { status: 200, receipt: { transactionHash: 'testtx' } } })
      case 'getTransaction':
        return Response.json({
          result: {
            meta: { err: null },
            transaction: {
              message: {
                accountKeys: [{ pubkey: delegate.address, signer: true }],
                instructions: [
                  { programId: MEMO, parsed: 'refill-' + db.pending(id)!.id },
                  {
                    programId: TOKEN_PROGRAM_ADDRESS,
                    parsed: {
                      type: 'transferChecked',
                      info: {
                        mint: USDC,
                        source,
                        destination: receiver,
                        authority: delegate.address,
                        tokenAmount: { amount: '10000' },
                      },
                    },
                  },
                  {
                    programId: TOKEN_PROGRAM_ADDRESS,
                    parsed: {
                      type: 'transferChecked',
                      info: {
                        mint: USDC,
                        source,
                        destination,
                        authority: delegate.address,
                        tokenAmount: { amount: '1000000' },
                      },
                    },
                  },
                ],
              },
            },
          },
        })
      default:
        throw new Error('Unexpected RPC call')
    }
  })
  await checkRefill(id, 'agent')
  assert.equal(submissions, 0)
  assert.ok(!db.jobs().some((job) => job.id === id))
  while (db.dashboard(id).balance > REFILL_THRESHOLD) db.spendCredit(id)
  assert.ok(db.jobs().some((job) => job.id === id))

  await checkRefill(id, 'purchase')
  assert.equal(submissions, 0)

  await checkRefill(id, 'agent')
  assert.equal(db.dashboard(id).error, null)
  assert.equal(submissions, 1)
  assert.equal(db.dashboard(id).balance, REFILL_THRESHOLD)
  await checkRefill(id, 'agent')
  assert.equal(db.dashboard(id).balance, REFILL_THRESHOLD + CREDITS_PER_PACK)
  assert.equal(db.dashboard(id).activity.spent, 1010000)
  assert.equal(db.dashboard(id).activity.fees, 10000)
  await checkRefill(id, 'agent')
  assert.equal(submissions, 1)
})
