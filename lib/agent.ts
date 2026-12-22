import { requireAccess, budgetSigner, reserve } from './budget'
import { devnetOnly } from './swap/transaction'
import { getFeeAccounts, estimateFee, submitPayment, taskStatus } from './1shot/relayer'
import { CREDIT_PRICE, REFILL_THRESHOLD } from './config'
import { USDC } from './solana/devnet'
import { buildRefillTransaction } from './solana/transaction'
import { checkReceipt } from './solana/receipt'
import { getSpendingLimit, checkFee } from './orders'
import {
  budget,
  approvalAmount,
  db,
  creditFee,
  createOrder,
  failOrder,
  pause,
  pending,
  saveTask,
  settle,
  user,
} from './database'
import type { Order, SavedOrder, Stage } from '@/types/type'

export async function buyWithBudget(
  id: string,
  budgetId: string,
  buyer: string,
  automatic = false,
) {
  const purpose = automatic ? 'auto' : 'credits'
  const merchant = user(id)?.merchant
  if (!merchant || pending(id)) throw new Error('Check the merchant and pending payments.')
  const grant = requireAccess(id, budgetId, purpose, buyer, merchant, CREDIT_PRICE + 1n)
  await devnetOnly()
  const signer = await budgetSigner(id, grant.delegate)
  const order: Order = {
    id: crypto.randomUUID(),
    action: 'buy',
    buyer,
    merchant,
    delegate: grant.delegate,
  }
  const limit = await getSpendingLimit(order)
  const accounts = await getFeeAccounts(USDC)
  const transaction = await buildRefillTransaction(order, signer, accounts)

  const quote = await estimateFee(transaction.unsigned)
  checkFee(quote.fee, limit)
  const signed = await transaction.signWithFee(quote.fee)

  // Reserve the order before sending so another tick can't pay for the same refill.
  reserve(id, grant.id, purpose, order, CREDIT_PRICE + quote.fee, () => {
    createOrder(id, order, true, undefined, !automatic)
    db.prepare('INSERT INTO credit_fees VALUES(?,?,?)').run(
      order.id,
      quote.fee,
      accounts.feeReceiver,
    )
  })
  const taskId = await submitPayment({ transaction: signed, context: quote.context })
  saveTask(order, taskId)
}

async function confirmPayment(order: SavedOrder) {
  let signature = order.signature

  if (order.task) {
    const result = await taskStatus(order.task)
    if (result.status >= 400)
      return failOrder(
        order,
        '1Shot could not complete the refill. Check the allowance and balance.',
      )
    signature = result.receipt?.transactionHash ?? null
  }

  if (signature) {
    if (order.action === 'approve') order.allowance = approvalAmount(order.id)
    const status = await checkReceipt(order, signature, creditFee(order.id))
    if (status === 'confirmed') return settle(order, signature)
    if (status === 'invalid') return failOrder(order, 'The receipt did not match this order.')
  }

  if (Date.now() - order.created <= 300_000) return
  if (!order.task) {
    return failOrder(order, 'Payment unverified. Check Devnet activity before trying again.')
  }

  pause(
    order.session,
    'Still awaiting confirmation. Check the transaction before making another payment.',
  )
}

export async function checkRefill(id: string, lesson: Stage) {
  const current = pending(id)
  if (current) return confirmPayment(current)

  const row = user(id)
  if (lesson !== 'agent' || !row?.active || row.balance > REFILL_THRESHOLD) return
  if (!row.owner || !row.merchant) return

  const grant = budget(id)
  if (!grant) return pause(id, 'Approve an agent budget first.')
  if (grant.expires <= Date.now()) return pause(id, 'Agent budget expired.')
  try {
    await buyWithBudget(id, grant.id, row.owner, true)
  } catch (error) {
    // Never resubmit a payment whose outcome is unknown.
    const payment = pending(id)
    if (!payment || payment.state === 'sending') {
      pause(id, error instanceof Error ? error.message : 'Could not refill. Check your allowance.')
    }
  }
}
