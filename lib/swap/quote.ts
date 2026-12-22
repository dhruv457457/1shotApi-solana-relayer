import { getBase64EncodedWireTransaction } from '@solana/kit'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { getFeeAccounts, estimateFee } from '../1shot/relayer'
import { rpc, USDC, tokenAccount } from '../solana/devnet'
import { buildSwap, destination, outputBalance } from './transaction'
import { pools, FEE_LIMIT, INPUT, WSOL, type Pool } from './config'
import type { Order, Receipt, FeeAccounts } from '@/types/type'

type Instructions = Receipt['transaction']['message']['instructions']
type Simulation = { value: { err: unknown; innerInstructions?: { instructions: Instructions }[] } }

export function getOutput(
  instructions: Instructions,
  pool: Pool,
  source: string,
  target: string,
  delegate: string,
  units = INPUT,
) {
  const transfers = instructions.flatMap((ix) =>
    ix.programId === TOKEN_PROGRAM_ADDRESS &&
    typeof ix.parsed === 'object' &&
    ix.parsed?.type === 'transferChecked'
      ? [ix.parsed.info]
      : [],
  )
  const input = transfers.find(
    (t) =>
      t.mint === USDC &&
      t.authority === delegate &&
      t.source === source &&
      t.destination === pool.input,
  )
  const output = transfers.find(
    (t) => t.mint === WSOL && t.source === pool.output && t.destination === target,
  )
  if (input?.tokenAmount?.amount !== units.toString() || !output?.tokenAmount?.amount)
    throw new Error('Pool returned unexpected transfers.')
  return BigInt(output.tokenAmount.amount)
}

async function simulate(order: Order, pool: Pool, accounts: FeeAccounts | null, preview: boolean) {
  const built = await buildSwap(order, pool, accounts, 1n, 1n, preview)
  const { value } = await rpc<Simulation>('simulateTransaction', [
    getBase64EncodedWireTransaction(built.tx),
    {
      encoding: 'base64',
      sigVerify: false,
      commitment: 'confirmed',
      innerInstructions: true,
    },
  ])
  if (value.err) throw new Error('Raydium simulation failed.')
  const transfers = value.innerInstructions?.flatMap((group) => group.instructions) ?? []
  const amount = getOutput(
    transfers,
    pool,
    await tokenAccount(order.buyer),
    await destination(order.buyer),
    order.delegate,
    order.input,
  )
  return { pool, amount }
}

export async function compare(order: Order, preview: boolean, standard = false) {
  await outputBalance(order.buyer)
  const accounts = standard ? null : await getFeeAccounts(USDC)
  const results = await Promise.allSettled(
    pools.map((pool) => simulate(order, pool, accounts, preview)),
  )
  const routes = results.flatMap((r) =>
    r.status === 'fulfilled' && r.value.amount > 0n ? [r.value] : [],
  )
  const best = routes.sort((a, b) => (a.amount > b.amount ? -1 : 1))[0]
  if (!best)
    throw new Error('Neither pool passed Devnet simulation. Check the USDC balance and retry.')
  return {
    best,
    accounts,
    routes: routes.map((r) => ({ pool: r.pool.id, output: r.amount.toString() })),
  }
}

export async function pricedSwap(
  order: Order,
  pool: Pool,
  accounts: FeeAccounts | null,
  minimum: bigint,
  preview: boolean,
) {
  const { tx, make } = await buildSwap(order, pool, accounts, minimum, 1n, preview)
  if (!accounts) return { tx, fee: 0n, context: '' }
  const { fee, context } = await estimateFee(getBase64EncodedWireTransaction(tx))
  if (fee <= 0n || fee > FEE_LIMIT || (order.input ?? INPUT) + fee > order.allowance!)
    throw new Error('1Shot fee exceeds this order’s limit.')
  return { tx: make(fee), fee, context }
}
