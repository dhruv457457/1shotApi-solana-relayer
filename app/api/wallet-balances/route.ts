const DEVNET_RPC = 'https://api.devnet.solana.com'
const DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'

import { TokenAccount } from "@/types/types"

async function solanaRpc<T>(method: string, params: unknown[]) {
  const response = await fetch(DEVNET_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    cache: 'no-store',
  })


const data = await response.json()
  if (!response.ok || data.error) {
    throw new Error(data.error?.message ?? 'Devnet RPC request failed')
  }

  return data.result as T
}







export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get('address')

  if (!address || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    return Response.json({ error: 'Enter a Solana address' }, { status: 400 })
  }

  try {
    const [native, tokens] = await Promise.all([
      solanaRpc<{ value: number }>('getBalance', [
        address,
        { commitment: 'confirmed' },
      ]),
      solanaRpc<{ value: TokenAccount[] }>('getTokenAccountsByOwner', [
        address,
        { mint: DEVNET_USDC_MINT },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]),
    ])



    const usdc = tokens.value.reduce(
      (total, token) =>
        total + Number(token.account.data.parsed.info.tokenAmount.uiAmountString),
      0,
    )


    
    return Response.json({ sol: native.value / 1_000_000_000, usdc })
  } catch {
    return Response.json({ error: 'Could not read Devnet balances' }, { status: 502 })
  }
}