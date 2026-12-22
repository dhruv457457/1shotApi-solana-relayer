import { address, blockhash } from '@solana/kit'
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import type { TokenInfo } from '@/types/type'

const endpoint = process.env.SOLANA_DEVNET_RPC || 'https://api.devnet.solana.com'

export const USDC = address('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU')
export const MEMO = address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')

export async function tokenAccount(owner: string) {
  const [account] = await findAssociatedTokenPda({
    owner: address(owner),
    mint: USDC,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })
  return account
}

export async function latestBlockhash() {
  const { value } = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>(
    'getLatestBlockhash',
    [{ commitment: 'confirmed' }],
  )
  return {
    blockhash: blockhash(value.blockhash),
    lastValidBlockHeight: BigInt(value.lastValidBlockHeight),
  }
}

export class RpcRateLimit extends Error {
  constructor(readonly seconds: number) {
    super('Devnet is limiting requests. Try again shortly.')
  }
}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  })
  if (response.status === 429)
    throw new RpcRateLimit(
      Math.min(15, Math.max(1, Number(response.headers.get('retry-after')) || 10)),
    )
  if (!response.ok) throw new Error('Devnet RPC unavailable. Please retry shortly.')
  const data = await response.json()
  if (data.error) throw new Error(data.error.message)
  return data.result
}

export async function account(owner: string) {
  const result = await rpc<{ value: { data: { parsed: { info: TokenInfo } } } | null }>(
    'getAccountInfo',
    [await tokenAccount(owner), { encoding: 'jsonParsed', commitment: 'confirmed' }],
  )
  const info = result.value?.data.parsed.info
  if (info && (info.mint !== USDC || info.owner !== owner))
    throw new Error('Unexpected token account.')
  return info
}

export async function balances(owner: string) {
  const [sol, usdc] = await Promise.all([
    rpc<{ value: number }>('getBalance', [owner, { commitment: 'confirmed' }]),
    account(owner),
  ])
  return {
    sol: sol.value / 1e9,
    usdc: Number(usdc?.tokenAmount.amount ?? 0) / 1e6,
    allowance: Number(usdc?.delegatedAmount?.amount ?? 0) / 1e6,
    delegate: usdc?.delegate ?? null,
  }
}
