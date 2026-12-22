import { createKeyPairSignerFromPrivateKeyBytes, getBase64Decoder, isAddress } from '@solana/kit'
import { account, latestBlockhash } from './solana/devnet'
import { validatePolicy } from './budget'
import { devnetOnly } from './swap/transaction'
import { createOrder, user } from './database'
import { CREDIT_PRICE, MAX_FEE, formatUsdc } from './config'
import { buildCreditPurchase, transactionMessage } from './solana/transaction'
import type { Order, OrderInput } from '@/types/type'

export async function prepareWalletOrder(id: string, input: OrderInput) {
  const row = user(id)!
  const { kind, buyer } = input
  const policy = kind === 'approve' ? validatePolicy(input.policy) : undefined
  const needsRecipient = kind === 'buy' || policy?.credits || policy?.research
  const merchant = needsRecipient
    ? process.env.NEXT_PUBLIC_MERCHANT_ADDRESS || (kind === 'buy' && row.merchant) || input.merchant
    : buyer

  if (!['buy', 'approve', 'revoke'].includes(kind)) throw new Error('Unknown wallet action.')
  if (
    !isAddress(buyer) ||
    !merchant ||
    !isAddress(merchant) ||
    (needsRecipient && merchant === buyer)
  ) {
    throw new Error('Enter a separate merchant wallet address on Devnet.')
  }
  if (row.owner && row.owner !== buyer)
    throw new Error('Reconnect the wallet that granted this allowance.')

  await devnetOnly()
  const delegate = (await createKeyPairSignerFromPrivateKeyBytes(row.seed)).address
  const info = await account(buyer)
  if (!info) throw new Error('Fund the connected wallet with Devnet USDC first.')

  if (kind !== 'buy' && info.delegate && info.delegate !== delegate) {
    throw new Error('Your USDC already has a different delegate. Use a dedicated Devnet account.')
  }

  if (kind !== 'revoke') {
    if (BigInt(info.tokenAmount.amount) < BigInt(policy?.amount ?? CREDIT_PRICE))
      throw new Error('Fund your Devnet USDC account first.')
    if (needsRecipient && !(await account(merchant)))
      throw new Error('Fund the merchant with Devnet USDC to create its token account.')
  }

  const order: Order = { id: crypto.randomUUID(), action: kind, buyer, merchant, delegate }
  if (policy) order.allowance = BigInt(policy.amount)
  if (kind === 'revoke' && !info.delegate)
    throw new Error('No delegation left to revoke. You can approve a new budget.')
  const instruction = await buildCreditPurchase(order)
  const tx = transactionMessage(buyer, await latestBlockhash(), order.id, [instruction])

  createOrder(id, order, false, policy)
  return { id: order.id, message: getBase64Decoder().decode(tx.messageBytes) }
}

export async function getSpendingLimit(order: Order, price = CREDIT_PRICE) {
  const info = await account(order.buyer)
  if (info?.delegate !== order.delegate) {
    throw new Error('This wallet has no active refill allowance.')
  }

  const allowance = BigInt(info.delegatedAmount?.amount ?? 0)
  const balance = BigInt(info.tokenAmount.amount)
  if (allowance <= price) throw new Error('Allowance spent. Approve a new budget to continue.')

  return allowance < balance ? allowance : balance
}

export function checkFee(fee: bigint, spendingLimit: bigint, price = CREDIT_PRICE) {
  if (fee < 1n || fee > MAX_FEE) {
    throw new Error(`Fee outside the ${formatUsdc(MAX_FEE)} USDC limit.`)
  }
  if (price + fee > spendingLimit) {
    throw new Error('The allowance or wallet balance cannot cover the purchase and fee.')
  }
}
