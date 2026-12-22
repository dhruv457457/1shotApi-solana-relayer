import { randomUUID } from 'node:crypto'
import {
  address,
  getPublicKeyFromAddress,
  getBase58Encoder,
  getBase64Decoder,
  getBase64Encoder,
  getBase64EncodedWireTransaction,
  getTransactionDecoder,
  signatureBytes,
  verifySignature,
  type Transaction,
} from '@solana/kit'
import { atomic, db } from '../database'
import { getFeeAccounts, submitPayment } from '../1shot/relayer'
import { rpc, USDC } from '../solana/devnet'
import { pools } from './config'
import { pricedSwap } from './quote'
import { devnetOnly } from './transaction'
import { save, type Row } from './store'
import type { Order } from '@/types/type'

export async function networkFee(tx: Transaction) {
  const message = getBase64Decoder().decode(tx.messageBytes)
  const { value } = await rpc<{ value: number | null }>('getFeeForMessage', [
    message,
    { commitment: 'confirmed' },
  ])
  if (!value || !Number.isSafeInteger(value))
    throw new Error('Could not quote the SOL fee. Refresh the quote.')
  return value
}

// Bind the wallet prompt to the reviewed pool, price floor and fee. No SPL approval.
export async function prepareManual(row: Row, order: Order) {
  const s = row.swap
  const pool = pools.find((p) => p.id === s.routes[0].pool)
  if (!pool || s.state !== 'review' || Date.now() >= s.expires)
    throw new Error('Refresh this quote first.')
  const accounts = s.mode === 'standard' ? null : await getFeeAccounts(USDC)
  const { tx, fee, context } = await pricedSwap(order, pool, accounts, BigInt(s.minimum), false)
  if (fee !== BigInt(s.fee) || (!accounts && (await networkFee(tx)) !== s.networkFee))
    throw new Error('Fee changed. Refresh your quote.')
  const request = randomUUID()
  s.pool = pool.id
  s.payer = accounts?.feePayer ?? s.buyer
  s.receiver = accounts?.feeReceiver
  atomic(() => {
    save(row)
    db.prepare('INSERT OR REPLACE INTO swap_messages VALUES(?,?,?,?,?)').run(
      s.id,
      request,
      getBase64EncodedWireTransaction(tx),
      context,
      Math.min(s.expires, Date.now() + 27000),
    )
  })
  return { id: request, message: getBase64Decoder().decode(tx.messageBytes), signOnly: true }
}

// Only a detached signature comes back from the browser. Never accept a replacement transaction.
export async function submitManual(row: Row, request: string, signature: string) {
  const s = row.swap
  if (
    s.mode === 'autonomous' ||
    s.state !== 'review' ||
    typeof signature !== 'string' ||
    signature.length > 88
  )
    throw new Error('Unexpected wallet signature.')
  const draft = db
    .prepare('SELECT * FROM swap_messages WHERE id=? AND request=?')
    .get(s.id, request)
  if (!draft) throw new Error('Refresh this quote first.')
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(draft.wire as string))
  const owner = address(s.buyer)
  const bytes = signatureBytes(getBase58Encoder().encode(signature))
  if (!(await verifySignature(await getPublicKeyFromAddress(owner), bytes, tx.messageBytes)))
    throw new Error('The signature does not match the reviewed swap.')
  await devnetOnly()
  const transaction = getBase64EncodedWireTransaction({
    ...tx,
    signatures: { ...tx.signatures, [owner]: bytes },
  })
  s.sentAt = Date.now()
  if (s.sentAt >= Number(draft.expires))
    throw new Error('Signing window expired. Refresh and sign a new quote.')
  s.state = 'sending'
  atomic(() => {
    save(row)
    db.prepare('DELETE FROM swap_messages WHERE id=?').run(s.id)
  })
  try {
    if (s.mode === 'standard') {
      s.signature = await rpc<string>('sendTransaction', [
        transaction,
        { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 2 },
      ])
      if (s.signature !== signature) throw new Error('Unexpected transaction signature.')
    } else {
      s.task = await submitPayment({ transaction, context: draft.context as string })
    }
    s.state = 'confirming'
  } catch {
    s.state = 'failed'
    s.error = 'Submission was not confirmed. Check Devnet before retrying.'
  }
  save(row)
}
