import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  getBase64EncodedWireTransaction,
  partiallySignTransaction,
  type KeyPairSigner,
  type Instruction,
} from '@solana/kit'
import {
  getApproveCheckedInstruction,
  getRevokeInstruction,
  getTransferCheckedInstruction,
} from '@solana-program/token'
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from '@solana-program/compute-budget'
import { latestBlockhash, USDC, MEMO, tokenAccount } from './devnet'
import { CREDIT_PRICE } from '../config'
import type { Order, FeeAccounts } from '@/types/type'

export async function buildCreditPurchase(order: Order, automated = false, amount = CREDIT_PRICE) {
  const token = { source: await tokenAccount(order.buyer), mint: USDC, decimals: 6 }
  const authority = createNoopSigner(address(automated ? order.delegate : order.buyer))

  if (order.action === 'approve') {
    if (!order.allowance || order.allowance < 1n) throw new Error('Missing approval amount.')
    return getApproveCheckedInstruction({
      ...token,
      owner: authority,
      delegate: address(order.delegate),
      amount: order.allowance,
    })
  }

  if (order.action === 'revoke') {
    return getRevokeInstruction({ source: token.source, owner: authority })
  }

  return getTransferCheckedInstruction({
    ...token,
    destination: await tokenAccount(order.merchant),
    authority,
    amount,
  })
}

export async function buildRefillTransaction(
  order: Order,
  signer: KeyPairSigner,
  accounts: FeeAccounts,
  amount = CREDIT_PRICE,
) {
  const payment = await buildCreditPurchase(order, true, amount)
  const source = payment.accounts[0].address // SPL transfer source
  const lifetime = await latestBlockhash()

  function build(fee: bigint) {
    const feePayment = getTransferCheckedInstruction({
      source,
      mint: USDC,
      destination: address(accounts.feeReceiver),
      authority: signer,
      amount: fee,
      decimals: 6,
    })

    return transactionMessage(accounts.feePayer, lifetime, order.id, [
      getSetComputeUnitLimitInstruction({ units: 100_000 }),
      getSetComputeUnitPriceInstruction({ microLamports: 1000n }),
      payment,
      feePayment,
    ])
  }

  // The estimate uses a one-unit placeholder. Only the quoted fee gets signed.
  const unsigned = getBase64EncodedWireTransaction(build(1n))

  async function signWithFee(fee: bigint) {
    const signed = await partiallySignTransaction([signer.keyPair], build(fee))
    return getBase64EncodedWireTransaction(signed)
  }

  return { unsigned, signWithFee }
}

// An order ID ties the public receipt to one private browser session.
export function transactionMessage(
  payer: string,
  lifetime: Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0],
  orderId: string,
  instructions: Instruction[],
) {
  const memo = { programAddress: MEMO, data: new TextEncoder().encode('refill-' + orderId) }
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (tx) => setTransactionMessageFeePayer(address(payer), tx),
    (tx) => setTransactionMessageLifetimeUsingBlockhash(lifetime, tx),
    (tx) => appendTransactionMessageInstructions([...instructions, memo], tx),
  )
  return compileTransaction(message)
}
