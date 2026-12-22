import { createKeyPairSignerFromPrivateKeyBytes } from '@solana/kit'
import { atomic, budget, db, pending, user } from './database'
import { BUDGETS, DURATIONS } from './config'
import { account } from './solana/devnet'
import type { Budget, Policy, TokenInfo } from '@/types/type'

type Purpose = 'swaps' | 'credits' | 'research' | 'auto'

export function validatePolicy(input: Policy | undefined): Policy {
  if (!input) throw new Error('Choose a budget.')
  const { amount, hours, swaps, research, credits, auto } = input
  if (
    !Number.isSafeInteger(amount) ||
    !BUDGETS.includes(amount / 1e6) ||
    !DURATIONS.includes(hours) ||
    [swaps, research, credits, auto].some((v) => typeof v !== 'boolean') ||
    !(swaps || research || credits) ||
    (auto && !credits) ||
    (credits && amount <= 1_000_000)
  )
    throw new Error('Choose a valid duration and budget. Credit packs need room for the fee.')
  return { amount, hours, swaps, research, credits, auto }
}

export function requireAccess(
  session: string,
  id: string,
  purpose: Purpose,
  owner: string,
  merchant: string,
  units: bigint,
) {
  const b = budget(session)
  if (!b || b.id !== id || b.owner !== owner)
    throw new Error('Agent budget changed. Review the plan again.')
  if (b.paused || Date.now() >= b.expires)
    throw new Error('Agent paused or expired. Open Agent budget.')
  if (!b[purpose] || (purpose === 'swaps' ? owner !== merchant : b.merchant !== merchant))
    throw new Error('This action or recipient is outside your agent permissions.')
  if (units <= 0n || units > BigInt(b.remaining))
    throw new Error('Insufficient agent budget including relay fees.')
  return b
}

export function checkAllowance(b: Budget, info: TokenInfo | undefined, units: bigint) {
  if (
    !info ||
    info.owner !== b.owner ||
    info.delegate !== b.delegate ||
    BigInt(info.delegatedAmount?.amount ?? 0) < units ||
    BigInt(info.tokenAmount.amount) < units
  )
    throw new Error('Check your USDC balance and remaining on-chain permission.')
}

export async function budgetSigner(session: string, delegate: string) {
  const signer = await createKeyPairSignerFromPrivateKeyBytes(user(session)!.seed)
  if (signer.address !== delegate) throw new Error('Unexpected agent signer.')
  return signer
}

// Reserve once, in the same transaction as the worker state change. A timeout may
// still settle on-chain, so an uncertain submission keeps its budget reserved.
export function reserve(
  session: string,
  id: string,
  purpose: Purpose,
  order: { id: string; buyer: string; merchant: string; delegate: string },
  units: bigint,
  commit: () => void,
) {
  atomic(() => {
    const b = requireAccess(session, id, purpose, order.buyer, order.merchant, units)
    if (b.delegate !== order.delegate) throw new Error('Agent changed.')
    db.prepare('INSERT INTO budget_debits VALUES(?,?,?,?)').run(order.id, id, purpose, units)
    db.prepare('UPDATE budgets SET remaining=remaining-? WHERE id=?').run(units, id)
    commit()
    const updated = budget(session)!
    if (updated.remaining < updated.scheduled)
      throw new Error('These funds are committed to another strategy.')
  })
}

export async function clearInactive(session: string, id: string) {
  const b = budget(session)
  if (!b || b.id !== id) throw new Error('Refresh your budget.')
  if ((await account(b.owner))?.delegate === b.delegate)
    throw new Error('Revoke the active on-chain allowance first.')
  atomic(() => {
    if (pending(session) || budget(session)?.id !== id) throw new Error('Refresh your budget.')
    db.prepare('UPDATE budgets SET live=0 WHERE id=?').run(id)
    db.prepare('UPDATE accounts SET owner=NULL,merchant=NULL,active=0,error=NULL WHERE id=?').run(
      session,
    )
  })
}

export async function resume(session: string, id: string) {
  const b = budget(session)
  if (!b || b.id !== id || !b.paused) throw new Error('Refresh your agent settings.')
  checkAllowance(b, await account(b.owner), 1n)
  atomic(() => {
    if (budget(session)?.id !== id || pending(session) || Date.now() >= b.expires || !b.remaining)
      throw new Error('Check your allowance and expiration before resuming.')
    db.prepare('UPDATE budgets SET paused=0 WHERE id=?').run(id)
    db.prepare('UPDATE accounts SET active=?,error=NULL WHERE id=?').run(Number(b.auto), session)
  })
}
