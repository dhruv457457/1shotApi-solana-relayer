import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  createKeyPairSignerFromPrivateKeyBytes,
  getBase64EncodedWireTransaction,
  isAddress,
  partiallySignTransaction,
} from '@solana/kit'
import { atomic, recordExecution, budget } from '../database'
import { requireAccess, checkAllowance, budgetSigner, reserve } from '../budget'
import { submitPayment, taskStatus } from '../1shot/relayer'
import { account, MEMO, rpc, tokenAccount, USDC } from '../solana/devnet'
import { authorizeStrategy } from '../1shot/delegation'
import { prepareManual, networkFee } from './manual'
import { checkReceipt } from '../solana/receipt'
import { FEE_LIMIT, WSOL, CPMM } from './config'
import { compare, pricedSwap } from './quote'
import { devnetOnly, destination } from './transaction'
import { save, start, type Row } from './store'
import {
  requiresAgent,
  totalCost,
  immediate,
  inputUnits,
  minimumOutput,
  validateStrategy,
  type Strategy,
} from './strategy'
import { modes, type Mode, type Swap } from './state'
import type { Order, Receipt } from '@/types/type'

export function order(s: Swap): Order {
  return {
    id: s.id,
    buyer: s.buyer,
    merchant: s.buyer,
    delegate: s.delegate,
    action: 'approve',
    input: inputUnits(s.plan),
    allowance: totalCost(s.plan, s.fee),
  }
}

function executionOrder(s: Swap) {
  const action = order(s)
  if (s.fills?.length) action.id += '-' + (s.fills.length + 1)
  return action
}

export async function preview(
  session: string,
  buyer: string,
  strategy: Strategy,
  mode: Mode = 'autonomous',
) {
  const plan = validateStrategy(strategy)
  if (!isAddress(buyer)) throw new Error('Connect your Devnet wallet first.')
  await devnetOnly()
  const info = await account(buyer)
  if (!modes.includes(mode)) throw new Error('Unknown execution mode.')
  const manual = mode !== 'autonomous'
  if (manual && requiresAgent(plan))
    throw new Error('Use Autonomous for scheduled or conditional swaps.')
  if (mode === 'standard' && plan.maxFee)
    throw new Error('Standard swaps pay SOL. Remove the USDC fee cap.')
  const amount = inputUnits(plan)
  let solBalance = 0
  const needSol =
    'Standard mode needs Devnet SOL for the network fee. Choose Relayer to pay in USDC.'
  if (mode === 'standard') {
    const { value } = await rpc<{ value: number }>('getBalance', [
      buyer,
      { commitment: 'confirmed' },
    ])
    solBalance = value
    if (!solBalance) throw new Error(needSol)
  }
  const grant = manual ? undefined : budget(session)
  if (grant) requireAccess(session, grant.id, 'swaps', buyer, buyer, amount)
  if (!manual && !grant && info?.delegate)
    throw new Error('This USDC account already has a delegate. Close that allowance first.')
  if (!info || BigInt(info.tokenAmount.amount) < amount)
    throw new Error('Fund this wallet with Devnet USDC first.')
  const seed = manual || grant ? null : randomBytes(32)
  const delegate = manual
    ? buyer
    : (grant?.delegate ?? (await createKeyPairSignerFromPrivateKeyBytes(seed!)).address)
  if (grant) checkAllowance(grant, info, amount)
  const s: Swap = {
    id: randomUUID(),
    mode,
    buyer,
    delegate,
    budgetId: grant?.id,
    target: await destination(buyer),
    plan,
    quotedAt: 0,
    routes: [],
    minimum: '0',
    fee: FEE_LIMIT.toString(),
    state: 'review',
    expires: 0,
  }
  const { best, routes, accounts } = await compare(order(s), !manual && !grant, mode === 'standard')
  const minimum = minimumOutput(best.amount, plan)
  s.quotedAt = Date.now()
  const quote = await pricedSwap(
    order(s),
    best.pool,
    accounts,
    minimumOutput(best.amount, immediate),
    !manual && !grant,
  )
  if (mode === 'standard') {
    s.networkFee = await networkFee(quote.tx)
    if (solBalance < s.networkFee) throw new Error(needSol)
  }
  s.minimum = minimum.toString()
  s.routes = routes
  s.fee = quote.fee.toString()
  if (plan.maxFee !== undefined && quote.fee > BigInt(plan.maxFee))
    throw new Error('Quoted relay fee exceeds your cap. No order created.')
  if (BigInt(info.tokenAmount.amount) < order(s).allowance!)
    throw new Error('Insufficient Devnet USDC for the entire schedule.')
  s.expires = s.quotedAt + 120000
  if (grant) {
    const cost = order(s).allowance!
    const current = requireAccess(session, grant.id, 'swaps', buyer, buyer, cost)
    checkAllowance(current, info, cost)
    if (current.scheduled + Number(cost) > current.remaining)
      throw new Error('Other strategies reserve part of this budget. Choose a smaller amount.')
  }
  start(session, s, seed)
  return s
}

export async function prepare(row: Row, revoke: boolean) {
  const s = row.swap
  await devnetOnly()
  const info = await account(s.buyer)
  if (!info) throw new Error('Missing USDC account.')
  const action = order(s)
  if (s.mode !== 'autonomous') {
    if (revoke) throw new Error('Manual swaps have no delegation.')
    return prepareManual(row, action)
  }
  return authorizeStrategy(row, action, info, revoke)
}

export function register(row: Row, id: string, signature: string) {
  const s = row.swap
  if (s.mode !== 'autonomous') throw new Error('Manual swaps do not accept approval receipts.')
  if (typeof signature !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(signature))
    throw new Error('Invalid signature.')
  if (s.approval === signature || s.revocation === signature) return
  if (s.state === 'signing' && id === s.id) {
    const now = Date.now()
    s.notBefore = now + s.plan.delay * 60_000
    // A late receipt must never resurrect an expired quote.
    if (now < s.expires) s.expires = now + s.plan.deadline * 60_000
    s.approval = signature
    s.state = 'checking'
  } else if (id && id === s.revokeId && ['stopped', 'failed', 'signing'].includes(s.state)) {
    s.revocation = signature
    s.state = 'revoking'
    s.expires = Date.now() + 180000
  } else throw new Error('Stale wallet request.')
  save(row)
}

export function stop(row: Row) {
  if (!['checking', 'watching', 'signing'].includes(row.swap.state))
    throw new Error('Already submitted or inactive.')
  row.swap.state = 'stopped'
  save(row)
}

async function trade(row: Row) {
  const s = row.swap
  await devnetOnly()
  const info = await account(s.buyer)
  const remaining = (s.plan.cycles ?? 1) - (s.fills?.length ?? 0)
  if (remaining < 1 || (!s.budgetId && !row.seed)) throw new Error('Schedule is closed.')
  const amount = inputUnits(s.plan)
  const limit = (amount + BigInt(s.fee)) * BigInt(remaining)
  const action = executionOrder(s)
  if (s.budgetId) {
    const grant = requireAccess(row.session, s.budgetId, 'swaps', s.buyer, s.buyer, limit)
    checkAllowance(grant, info, limit)
  } else if (
    info?.delegate !== s.delegate ||
    BigInt(info.delegatedAmount?.amount ?? 0) !== limit ||
    BigInt(info.tokenAmount.amount) < limit
  )
    throw new Error('The approved delegate, limit or available balance changed.')
  const { best, routes, accounts } = await compare(action, false)
  if (!accounts) throw new Error('Missing relay accounts.')
  s.routes = routes
  s.quotedAt = Date.now()
  if (best.amount < BigInt(s.minimum)) return save(row)
  const { tx, fee, context } = await pricedSwap(
    action,
    best.pool,
    accounts,
    BigInt(s.minimum),
    false,
  )
  if (fee !== BigInt(s.fee) || fee > BigInt(s.plan.maxFee ?? FEE_LIMIT))
    throw new Error('The relay fee changed. Review a new order.')
  const signer = s.budgetId
    ? await budgetSigner(row.session, s.delegate)
    : await createKeyPairSignerFromPrivateKeyBytes(row.seed!)
  if (signer.address !== s.delegate) throw new Error('Unexpected signer.')
  const signed = await partiallySignTransaction([signer.keyPair], tx)
  if (Date.now() >= s.expires) throw new Error('Swap expired before submission.')
  s.state = 'sending'
  s.sentAt = Date.now()
  s.pool = best.pool.id
  s.receiver = accounts.feeReceiver
  s.payer = accounts.feePayer
  if (s.budgetId) reserve(row.session, s.budgetId, 'swaps', action, amount + fee, () => save(row))
  else save(row)
  s.task = await submitPayment({ transaction: getBase64EncodedWireTransaction(signed), context })
  s.state = 'confirming'
  save(row)
}

type TokenBalance = {
  accountIndex: number
  mint: string
  owner: string
  uiTokenAmount: { amount: string }
}
type SwapReceipt = Receipt & {
  meta: {
    preBalances?: number[]
    postBalances?: number[]
    preTokenBalances: TokenBalance[]
    postTokenBalances: TokenBalance[]
  }
}

export async function verifySwap(s: Swap, tx: SwapReceipt) {
  const { accountKeys, instructions } = tx.transaction.message
  if (
    !tx.meta ||
    tx.meta.err ||
    accountKeys[0]?.pubkey !== s.payer ||
    !accountKeys.some((k) => k.signer && k.pubkey === s.delegate) ||
    !accountKeys.some((k) => k.pubkey === s.pool) ||
    !instructions.some((ix) => ix.programId === CPMM) ||
    !instructions.some(
      (ix) => ix.programId === MEMO && ix.parsed === 'refill-' + executionOrder(s).id,
    )
  )
    throw new Error('Unexpected swap receipt.')
  const source = await tokenAccount(s.buyer)
  const delta = (key: string, mint: string) => {
    const index = accountKeys.findIndex((k) => k.pubkey === key)
    const amount = (list: TokenBalance[]) =>
      list.find((t) => t.accountIndex === index && t.owner === s.buyer && t.mint === mint)
        ?.uiTokenAmount.amount
    const before = amount(tx.meta.preTokenBalances)
    const after = amount(tx.meta.postTokenBalances)
    if (!before || !after) throw new Error('Missing wallet token balances.')
    return BigInt(after) - BigInt(before)
  }
  const output = delta(await destination(s.buyer), WSOL)
  const paid =
    s.mode === 'standard' ||
    instructions.some((ix) => {
      if (
        ix.programId !== TOKEN_PROGRAM_ADDRESS ||
        !ix.parsed ||
        typeof ix.parsed === 'string' ||
        ix.parsed.type !== 'transferChecked'
      )
        return false
      const info = ix.parsed.info
      return (
        info.source === source &&
        info.authority === s.delegate &&
        info.destination === s.receiver &&
        info.mint === USDC &&
        info.tokenAmount?.amount === s.fee
      )
    })
  if (
    !paid ||
    delta(source, USDC) !== -(inputUnits(s.plan) + BigInt(s.fee)) ||
    output < BigInt(s.minimum)
  )
    throw new Error('Swap amounts did not match the approved limits.')
  return output.toString()
}

async function confirm(row: Row) {
  const s = row.swap
  // A failed status read can be retried until the confirmation deadline. Never resend.
  const status =
    s.mode === 'standard' ? undefined : await taskStatus(s.task!).catch(() => undefined)
  if (status && status.status >= 400) throw new Error('1Shot rejected this transaction.')
  const signature = s.mode === 'standard' ? s.signature : status?.receipt?.transactionHash
  if (!signature) return
  const tx = await rpc<SwapReceipt | null>('getTransaction', [
    signature,
    { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 },
  ]).catch(() => null)
  if (!tx) return
  if (s.fills?.some((fill) => fill.signature === signature))
    throw new Error('Duplicate swap receipt.')
  const output = await verifySwap(s, tx)
  const index = (s.fills?.length ?? 0) + 1
  const buyerIndex = tx.transaction.message.accountKeys.findIndex((k) => k.pubkey === s.buyer)
  const before = tx.meta.preBalances?.[buyerIndex]
  const after = tx.meta.postBalances?.[buyerIndex]
  // The buyer's native account normally isn't in the delegated transaction.
  const nativeSpent =
    buyerIndex < 0
      ? 0
      : before === undefined || after === undefined
        ? null
        : Math.max(0, before - after)
  const total = s.plan.cycles ?? 1
  const complete = (next?: number) =>
    atomic(() => {
      recordExecution(
        row.session,
        {
          label: 'Swap ' + index + ' of ' + total,
          amount: Number(inputUnits(s.plan)),
          fee: Number(s.fee),
          signature,
          swap: { id: s.id, mode: s.mode, index, total, output, nativeSpent, next },
        },
        s.budgetId,
      )
      save(row)
    })
  if (s.plan.cycles) {
    s.fills ??= []
    s.fills.push({ signature, output, pool: s.pool! })
    if (s.fills.length < s.plan.cycles) {
      s.notBefore = Date.now() + s.plan.interval! * 60000
      s.task = undefined
      s.sentAt = undefined
      s.state = 'watching'
      if (s.notBefore >= s.expires) {
        s.state = 'failed'
        s.error = 'The next swap falls outside your time limit.'
        return complete()
      }
      return complete(s.notBefore)
    }
  }
  s.signature = signature
  s.output = output
  s.state = 'done'
  complete()
}

export async function tick(row: Row) {
  const s = row.swap
  try {
    if (s.state === 'sending' || s.state === 'confirming') {
      if (Date.now() - (s.sentAt ?? 0) > 300000)
        throw new Error('Confirmation timed out. Check Devnet before retrying.')
      if (s.state === 'confirming') await confirm(row)
      return
    }
    if (Date.now() >= s.expires) throw new Error('Order expired.')
    if (s.state === 'watching') {
      if (s.budgetId && budget(row.session)?.paused) return
      if (!s.notBefore) throw new Error('Missing swap start time.')
      if (Date.now() < s.notBefore) return
      return await trade(row)
    }
    if (s.state !== 'checking' && s.state !== 'revoking') return
    const revoke = s.state === 'revoking'
    const action = order(s)
    if (revoke) {
      action.id = s.revokeId!
      action.action = 'revoke'
    }
    const status = await checkReceipt(
      { ...action, automated: 0 },
      revoke ? s.revocation! : s.approval!,
    )
    if (status === 'pending') return
    if (status !== 'confirmed') throw new Error('Wallet permission could not be verified.')
    s.state = revoke ? 'revoked' : 'watching'
    atomic(() => {
      recordExecution(row.session, {
        label: revoke ? 'Swap permission revoked' : 'Swap approved',
        amount: 0,
        fee: 0,
        signature: revoke ? s.revocation! : s.approval!,
      })
      save(row)
    })
  } catch (error) {
    s.error =
      s.state === 'sending'
        ? 'Submission uncertain. Check Devnet. No automatic retry.'
        : error instanceof Error
          ? error.message
          : 'Swap stopped.'
    s.state = 'failed'
    save(row)
  }
}
