import { createKeyPairSignerFromPrivateKeyBytes } from '@solana/kit'
import { atomic, recordExecution } from '../database'
import { budgetSigner, requireAccess, reserve } from '../budget'
import { devnetOnly } from '../swap/transaction'
import { estimateFee, getFeeAccounts, submitPayment, taskStatus } from '../1shot/relayer'
import { checkFee, getSpendingLimit } from '../orders'
import { USDC } from '../solana/devnet'
import { buildRefillTransaction } from '../solana/transaction'
import { checkReceipt } from '../solana/receipt'
import { catalog, spent, type Research, type Step } from './catalog'
import { save, type RecordRow } from './store'
import { readService, summarize } from './services'
import type { Order } from '@/types/type'

export function orderFor(run: Research, action: Order['action'], id: string): Order {
  return {
    id,
    action,
    buyer: run.buyer,
    merchant: run.merchant,
    delegate: run.delegate,
    allowance: BigInt(run.cap),
  }
}

async function pay(row: RecordRow, step: Step) {
  const { run } = row
  const order = orderFor(run, 'buy', step.id)
  const price = BigInt(catalog[step.tool].price)
  if (run.budgetId) {
    await devnetOnly()
    requireAccess(row.session, run.budgetId, 'research', run.buyer, run.merchant, price)
  }
  const signer = run.budgetId
    ? await budgetSigner(row.session, run.delegate)
    : await createKeyPairSignerFromPrivateKeyBytes(row.seed)
  if (signer.address !== run.delegate || BigInt(step.price) !== price) {
    throw new Error('Payment details changed. Start a new run.')
  }

  const available = await getSpendingLimit(order, price)
  const accounts = await getFeeAccounts(USDC)
  const tx = await buildRefillTransaction(order, signer, accounts, price)
  const quote = await estimateFee(tx.unsigned)
  checkFee(quote.fee, available, price)
  if (spent(run) + step.price + Number(quote.fee) > Math.min(run.budget, run.cap)) {
    throw new Error('The service and fee exceed the approved budget.')
  }

  const signed = await tx.signWithFee(quote.fee)
  step.fee = Number(quote.fee)
  step.receiver = accounts.feeReceiver
  run.state = 'sending'
  run.started = Date.now()
  if (run.budgetId)
    reserve(row.session, run.budgetId, 'research', order, price + quote.fee, () => save(row))
  else save(row)
  step.task = await submitPayment({ transaction: signed, context: quote.context })
  run.state = 'confirming'
  save(row)
}

async function confirmService(row: RecordRow, step: Step) {
  const { run } = row
  const task = await taskStatus(step.task!)
  if (task.status >= 400) throw new Error('1Shot declined this service payment.')
  const signature = task.receipt?.transactionHash
  if (!signature) return

  const order = orderFor(run, 'buy', step.id)
  const result = await checkReceipt({ ...order, automated: 1 }, signature, {
    price: BigInt(step.price),
    fee: BigInt(step.fee!),
    receiver: step.receiver!,
  })
  if (result === 'pending') return
  if (result !== 'confirmed') throw new Error('Payment did not match the service order.')

  // The private service is called only after the exact payment clears.
  step.signature = signature
  const walletRead = run.steps.some((item) => item.tool === 'helius' && item.signature)
  step.result = readService(step.tool, row.question, walletRead)
  run.state = run.steps.every((item) => item.signature) ? 'done' : 'working'
  if (run.state === 'done') run.report = summarize(run.steps, row.question)
  run.started = Date.now()
  atomic(() => {
    recordExecution(
      row.session,
      {
        label: catalog[step.tool].name + ' · sample research',
        signature,
        amount: step.price,
        fee: step.fee!,
      },
      run.budgetId,
    )
    save(row)
  })
}

export async function advance(row: RecordRow) {
  const { run } = row
  try {
    if (Date.now() - (run.started ?? 0) > 300_000) {
      throw new Error('Confirmation timed out. Check Devnet before retrying.')
    }

    if (run.state === 'approving' || run.state === 'revoking') {
      const revoke = run.state === 'revoking'
      const order = orderFor(
        run,
        revoke ? 'revoke' : 'approve',
        revoke ? run.revokeId! : run.approvalId!,
      )
      const result = await checkReceipt(
        { ...order, automated: 0 },
        revoke ? run.revocation! : run.approval!,
      )
      if (result === 'pending') return
      if (result !== 'confirmed') throw new Error('Wallet receipt failed verification.')
      run.state = revoke ? 'revoked' : 'working'
      run.started = Date.now()
      return atomic(() => {
        recordExecution(row.session, {
          label: revoke ? 'Research permission revoked' : 'Research approved',
          amount: 0,
          fee: 0,
          signature: revoke ? run.revocation! : run.approval!,
        })
        save(row)
      })
    }

    const step = run.steps.find((item) => !item.signature)
    if (!step) return
    if (run.state === 'working') await pay(row, step)
    else if (run.state === 'confirming') await confirmService(row, step)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not finish this run.'
    if (run.state === 'sending') {
      run.error = 'Submission uncertain. Check Devnet before trying again. No automatic retry.'
    } else {
      run.error = message
    }
    if (run.state === 'revoking') delete run.revocation
    run.state = 'failed'
    save(row)
  }
}
