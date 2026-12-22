import { AccountRole, address, createNoopSigner, type Instruction } from '@solana/kit'
import {
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  getTransferCheckedInstruction,
} from '@solana-program/token'
import {
  getSetComputeUnitLimitInstruction,
  getSetComputeUnitPriceInstruction,
} from '@solana-program/compute-budget'
import { USDC, latestBlockhash, rpc, tokenAccount } from '../solana/devnet'
import { buildCreditPurchase, transactionMessage } from '../solana/transaction'
import { AUTHORITY, CPMM, DEVNET, INPUT, WSOL, type Pool } from './config'
import type { FeeAccounts, Order } from '@/types/type'

export async function devnetOnly() {
  if ((await rpc<string>('getGenesisHash', [])) !== DEVNET)
    throw new Error('Only Solana Devnet is allowed.')
}

export async function destination(buyer: string) {
  const [ata] = await findAssociatedTokenPda({
    owner: address(buyer),
    mint: address(WSOL),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })
  return ata
}

export async function outputBalance(buyer: string) {
  const info = await rpc<{
    value: null | {
      owner: string
      data: { parsed: { info: { mint: string; owner: string; tokenAmount: { amount: string } } } }
    }
  }>('getAccountInfo', [
    await destination(buyer),
    { encoding: 'jsonParsed', commitment: 'confirmed' },
  ])
  if (!info.value) throw new Error('Your Devnet wallet needs a wrapped SOL token account first.')
  const token = info.value.data.parsed.info
  if (info.value.owner !== TOKEN_PROGRAM_ADDRESS || token.mint !== WSOL || token.owner !== buyer)
    throw new Error('Unexpected wrapped SOL account.')
  return BigInt(token.tokenAmount.amount)
}

// Raydium swap_base_input. The minimum is checked by the pool during execution.
export function swapInstruction(
  pool: Pool,
  signer: string,
  source: string,
  target: string,
  minimum: bigint,
  amount = INPUT,
): Instruction {
  if (minimum < 1n) throw new Error('A positive minimum is required.')
  const data = Buffer.alloc(24)
  data.set([143, 190, 90, 218, 196, 30, 51, 222])
  data.writeBigUInt64LE(amount, 8)
  data.writeBigUInt64LE(minimum, 16)
  const ro = (key: string) => ({ address: address(key), role: AccountRole.READONLY })
  const rw = (key: string) => ({ address: address(key), role: AccountRole.WRITABLE })
  return {
    programAddress: address(CPMM),
    data,
    accounts: [
      { address: address(signer), role: AccountRole.READONLY_SIGNER },
      ro(AUTHORITY),
      ro(pool.config),
      rw(pool.id),
      rw(source),
      rw(target),
      rw(pool.input),
      rw(pool.output),
      ro(TOKEN_PROGRAM_ADDRESS),
      ro(TOKEN_PROGRAM_ADDRESS),
      ro(USDC),
      ro(WSOL),
      rw(pool.observation),
    ],
  }
}

export async function buildSwap(
  order: Order,
  pool: Pool,
  accounts: FeeAccounts | null,
  minimum: bigint,
  fee: bigint,
  preview = false,
) {
  const source = await tokenAccount(order.buyer)
  const target = await destination(order.buyer)
  const delegate = createNoopSigner(address(order.delegate))
  const swap = swapInstruction(pool, delegate.address, source, target, minimum, order.input)
  const block = await latestBlockhash()
  if (!accounts) {
    const tx = transactionMessage(order.buyer, block, order.id, [swap])
    return { tx, make: () => tx }
  }
  const payment = (amount: bigint) =>
    getTransferCheckedInstruction({
      source,
      mint: USDC,
      decimals: 6,
      destination: address(accounts.feeReceiver),
      authority: delegate,
      amount,
    })
  // An unsigned preflight can simulate the owner's approval in the same transaction.
  // The real swap uses either the owner or the delegate, plus the relay fee payer.
  const setup = preview ? [await buildCreditPurchase({ ...order, action: 'approve' })] : []
  const make = (price: bigint) =>
    transactionMessage(accounts.feePayer, block, order.id, [
      getSetComputeUnitLimitInstruction({ units: 250000 }),
      getSetComputeUnitPriceInstruction({ microLamports: 1000n }),
      ...setup,
      swap,
      payment(price),
    ])
  return { make, tx: make(fee) }
}
