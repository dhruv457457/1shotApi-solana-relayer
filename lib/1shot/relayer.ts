import { NETWORK } from '../config'
import type { Capabilities, FeeAccounts, Quote, RelayPayload, RelayerTask } from '@/types/type'

async function relay<T>(method: string, params: unknown): Promise<T> {
  const response = await fetch('https://relayer.1shotapi.dev/relayers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  })

  const json = await response.json().catch(() => null)
  if (!json)
    throw new Error(
      '1Shot returned an invalid response (HTTP ' +
        response.status +
        '). Check the relayer status.',
    )
  if (json.error || !response.ok) throw new Error(json.error?.message || '1Shot is unavailable.')

  return json.result
}

// 1. Find the relayer's SOL fee payer and its account for the requested fee token.
export async function getFeeAccounts(mint: string): Promise<FeeAccounts> {
  const capabilities = await relay<Record<string, Capabilities>>('relayer_getCapabilities', [
    NETWORK,
  ])
  const { feePayer, tokens } = capabilities[NETWORK]
  const token = tokens.find((token) => token.mint === mint)

  if (!token) throw new Error('Devnet USDC is currently unavailable.')

  return { feePayer, feeReceiver: token.feeReceiverTokenAccount }
}

// 2. Send an unsigned transaction for a fee quote. Keep the context for submission.
export async function estimateFee(transaction: string) {
  const quote = await relay<Quote>('relayer_estimateSolanaTransaction', {
    chainId: NETWORK,
    transaction,
  })

  if (!quote.success) throw new Error(quote.error || '1Shot declined this transaction.')

  return { fee: BigInt(quote.requiredPaymentAmount), context: quote.context }
}

// 3. The owner or agent has signed their part. 1Shot signs as the fee payer and broadcasts.
export function submitPayment(payload: RelayPayload) {
  return relay<string>('relayer_sendSolanaTransaction', { chainId: NETWORK, ...payload })
}

// 4. The task ID tracks submission. Verify the resulting transaction on Devnet separately.
export function taskStatus(id: string) {
  return relay<RelayerTask>('relayer_getStatus', { id, logs: false })
}
