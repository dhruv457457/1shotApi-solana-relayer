import { randomUUID } from 'node:crypto'
import { address, getBase64Decoder } from '@solana/kit'
import { atomic, budget } from '../database'
import { requireAccess, checkAllowance } from '../budget'
import { latestBlockhash } from '../solana/devnet'
import { buildCreditPurchase, transactionMessage } from '../solana/transaction'
import { validateStrategy } from '../swap/strategy'
import { save, type Row } from '../swap/store'
import type { Order, TokenInfo } from '@/types/type'

// SPL, not the relayer, grants spending authority. A shared grant can back several schedules.
export async function authorizeStrategy(row: Row, action: Order, info: TokenInfo, revoke: boolean) {
  const s = row.swap
  if (s.budgetId) {
    if (revoke) throw new Error('Revoke the shared allowance in Agent budget.')
    if (s.state !== 'review' || Date.now() >= s.expires)
      throw new Error('Preview expired. Refresh the quote.')
    const id = s.budgetId
    const cost = action.allowance!
    validateStrategy(s.plan)
    atomic(() => {
      const grant = requireAccess(row.session, id, 'swaps', s.buyer, s.buyer, cost)
      const committed = cost + BigInt(grant.scheduled)
      if (committed > BigInt(grant.remaining))
        throw new Error(
          'Other strategies already reserve part of this budget. Choose a smaller amount.',
        )
      checkAllowance(grant, info, committed)

      const now = Date.now()
      s.notBefore = now + s.plan.delay * 60000
      s.expires = Math.min(grant.expires, now + s.plan.deadline * 60000)
      const lastDelay = ((s.plan.cycles ?? 1) - 1) * (s.plan.interval ?? 0) * 60000
      if (s.notBefore + lastDelay >= s.expires)
        throw new Error('Budget expires before the schedule can finish.')

      s.state = 'watching'
      save(row)
    })
    return null
  }
  if (revoke) {
    if (!['stopped', 'failed', 'signing'].includes(s.state))
      throw new Error('Stop the swap before revoking.')
    if (info.delegate !== s.delegate) {
      s.state = 'revoked'
      save(row)
      return null
    }
    action.action = 'revoke'
    action.id = randomUUID()
    s.revokeId = action.id
  } else {
    if (s.state !== 'review' || Date.now() >= s.expires)
      throw new Error('Preview expired. Get fresh quotes.')
    if (budget(row.session)) throw new Error('Agent budget changed. Refresh this quote.')
    if (info.delegate) throw new Error('A delegate is already active. Refresh your wallet.')
    if (BigInt(info.tokenAmount.amount) < action.allowance!)
      throw new Error('Refresh your balance before signing.')
    s.state = 'signing'
    validateStrategy(s.plan)
  }
  const instruction = await buildCreditPurchase(action)
  const tx = transactionMessage(address(s.buyer), await latestBlockhash(), action.id, [instruction])
  save(row)
  return { id: action.id, message: getBase64Decoder().decode(tx.messageBytes) }
}
