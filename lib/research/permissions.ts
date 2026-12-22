import { address, getBase64Decoder, isAddress } from '@solana/kit'
import { buildCreditPurchase, transactionMessage } from '../solana/transaction'
import { account, latestBlockhash } from '../solana/devnet'
import { budget } from '../database'
import { checkAllowance, requireAccess } from '../budget'
import { devnetOnly } from '../swap/transaction'
import { orderFor } from './runner'
import { save, type RecordRow } from './store'
import { inProgress } from './catalog'

export async function prepare(row: RecordRow, buyer: string, merchant: string, revoke: boolean) {
  const { run } = row
  if (inProgress(run)) throw new Error('Wait for this run to finish.')
  if (!isAddress(buyer)) throw new Error('Connect your Solana wallet first.')
  if (revoke) {
    if (!run.approval || run.revocation || run.buyer !== buyer)
      throw new Error('Reconnect the original wallet.')
  } else {
    if (run.state !== 'review' || !run.steps.length) throw new Error('Plan a new task first.')
    if (!isAddress(merchant) || merchant === buyer)
      throw new Error('Use a different Solana wallet for the service payment.')
    if (
      process.env.NEXT_PUBLIC_MERCHANT_ADDRESS &&
      merchant !== process.env.NEXT_PUBLIC_MERCHANT_ADDRESS
    )
      throw new Error('Use the configured service wallet.')
    if (!(await account(merchant)))
      throw new Error('Fund the service wallet with Devnet USDC first.')
    run.buyer = buyer
    run.merchant = merchant
  }

  const grant = budget(row.session)
  if (grant && !revoke) {
    await devnetOnly()
    const cost = BigInt(run.cap)
    const info = await account(buyer)
    const current = requireAccess(row.session, grant.id, 'research', buyer, merchant, cost)
    checkAllowance(current, info, cost)
    run.budgetId = current.id
    run.delegate = current.delegate
    run.state = 'working'
    run.started = Date.now()
    save(row)
    return null
  }
  const info = await account(buyer)
  if (!info) throw new Error('Fund your wallet with Devnet USDC first.')
  if (!revoke && info.delegate && info.delegate !== run.delegate) {
    throw new Error('This USDC account has another delegate. Revoke it in the original app first.')
  }
  if (!revoke && BigInt(info.tokenAmount.amount) < BigInt(run.cap)) {
    throw new Error('Your wallet needs enough Devnet USDC for the cap and wallet fee.')
  }
  if (revoke && info.delegate !== run.delegate) {
    run.state = 'revoked'
    save(row)
    return null
  }

  const id = crypto.randomUUID()
  const order = orderFor(run, revoke ? 'revoke' : 'approve', id)
  const instruction = await buildCreditPurchase(order)
  const transaction = transactionMessage(address(buyer), await latestBlockhash(), id, [instruction])
  if (revoke) run.revokeId = id
  else run.approvalId = id
  run.started = Date.now()
  save(row)

  return { id, message: getBase64Decoder().decode(transaction.messageBytes) }
}

export function submitSignature(row: RecordRow, id: string, signature: string) {
  const { run } = row
  if (!/^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(signature)) throw new Error('Invalid wallet receipt.')
  if (run.approval === signature || run.revocation === signature) return
  if (inProgress(run) || Date.now() - (run.started ?? 0) > 900_000)
    throw new Error('Approval expired or already in progress.')

  if (id && run.approvalId === id && run.state === 'review') {
    run.approval = signature
    run.state = 'approving'
  } else if (id && run.revokeId === id && run.approval && !run.revocation) {
    run.revocation = signature
    run.state = 'revoking'
  } else throw new Error('Unknown wallet order.')

  run.started = Date.now()
  save(row)
}
