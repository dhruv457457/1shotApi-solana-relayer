import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { CREDIT_PRICE } from '../config'
import { MEMO, tokenAccount, USDC, rpc } from './devnet'
import type { Receipt, Order } from '@/types/type'

export async function checkReceipt(
  order: Order & { automated: number },
  signature: string,
  payment?: { price: bigint; fee: bigint; receiver: string },
) {
  const result = await rpc<Receipt | null>('getTransaction', [
    signature,
    { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
  ])
  if (!result) return 'pending'

  const { accountKeys, instructions } = result.transaction.message
  const signer = order.automated ? order.delegate : order.buyer
  const signed = accountKeys.some((key) => key.signer && key.pubkey === signer)
  const memos = instructions.filter((ix) => ix.programId === MEMO)

  if (
    !result.meta ||
    result.meta.err ||
    !signed ||
    memos.length !== 1 ||
    memos[0].parsed !== 'refill-' + order.id
  )
    return 'invalid'

  const source = await tokenAccount(order.buyer)
  const destination = await tokenAccount(order.merchant)

  const matches = instructions.some((ix) => {
    if (ix.programId !== TOKEN_PROGRAM_ADDRESS || !ix.parsed || typeof ix.parsed === 'string')
      return false
    const { type, info } = ix.parsed
    switch (order.action) {
      case 'buy':
        return (
          type === 'transferChecked' &&
          info.source === source &&
          info.mint === USDC &&
          info.destination === destination &&
          info.authority === signer &&
          info.tokenAmount?.amount === (payment?.price ?? CREDIT_PRICE).toString()
        )
      case 'approve':
        return (
          type === 'approveChecked' &&
          info.source === source &&
          info.owner === signer &&
          info.mint === USDC &&
          info.delegate === order.delegate &&
          !!order.allowance &&
          info.tokenAmount?.amount === order.allowance.toString()
        )
      case 'revoke':
        return type === 'revoke' && info.source === source && info.owner === signer
    }
  })

  if (!matches) return 'invalid'
  if (payment) {
    const transfers = instructions.flatMap((ix) =>
      ix.programId === TOKEN_PROGRAM_ADDRESS &&
      typeof ix.parsed === 'object' &&
      ix.parsed?.type === 'transferChecked' &&
      ix.parsed.info.source === source
        ? [ix.parsed.info]
        : [],
    )
    const paidFee = transfers.some(
      (info) =>
        info.mint === USDC &&
        info.authority === signer &&
        info.destination === payment.receiver &&
        info.tokenAmount?.amount === payment.fee.toString(),
    )
    if (transfers.length !== 2 || !paidFee || payment.receiver === destination) return 'invalid'
  }
  return 'confirmed'
}
