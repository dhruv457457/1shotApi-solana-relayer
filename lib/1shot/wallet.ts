import { NETWORK } from '../config'
import type { WalletProxy } from '@/types/type'

// Load the browser SDK only when the app connects or restores a session.
export async function createWallet(container: HTMLDivElement) {
  const { OWSProxy } = await import('@1shotapi/ows-provider')
  return OWSProxy.create(container, 'https://wallet.1shotapi.com/')
}

export async function getDevnetAddress(wallet: WalletProxy) {
  const { SolanaChainId } = await import('@1shotapi/ows-types')
  const chainId = SolanaChainId(NETWORK)

  await wallet.rpc('switchChain', { chainId })
  return wallet.solana.getAccountAddress({ chainId })
}

// Sign exactly the reviewed message. Standard and relayer modes choose different broadcasters.
export async function signSwap(wallet: WalletProxy, message: string) {
  const { Base64String } = await import('@1shotapi/ows-types')
  const { signatures } = await wallet.solana.signTransaction({
    transactions: [Base64String(message)],
  })
  if (signatures.length !== 1) throw new Error('Expected a single wallet signature.')
  return signatures[0]
}

export async function signAndSend(wallet: WalletProxy, message: string) {
  const { Base64String, SolanaChainId } = await import('@1shotapi/ows-types')

  const { signature } = await wallet.solana.signAndSendTransaction({
    chainId: SolanaChainId(NETWORK),
    transaction: Base64String(message),
  })

  return signature
}
