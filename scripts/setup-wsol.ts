// Devnet only. An app operator covers account rent once. No user key or token approval needed.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import {
  address,
  createKeyPairSignerFromPrivateKeyBytes,
  getBase64EncodedWireTransaction,
  partiallySignTransaction,
} from '@solana/kit'
import { getCreateAssociatedTokenIdempotentInstructionAsync } from '@solana-program/token'
import { WSOL } from '../lib/swap/config'
import { destination, devnetOnly, outputBalance } from '../lib/swap/transaction'
import { transactionMessage } from '../lib/solana/transaction'
import { latestBlockhash, rpc } from '../lib/solana/devnet'

async function setup() {
  const owner = address(process.argv[2])
  await devnetOnly()
  const path = 'credits.sqlite.swap-devnet'
  if (!existsSync(path)) writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 })
  const payer = await createKeyPairSignerFromPrivateKeyBytes(readFileSync(path))
  const ata = await destination(owner)
  const info = await rpc<{ value: unknown }>('getAccountInfo', [ata, { encoding: 'base64' }])
  if (info.value) {
    await outputBalance(owner)
    console.log('Wrapped SOL account ready', ata)
    return
  }
  const balance = await rpc<{ value: number }>('getBalance', [payer.address])
  const rent = await rpc<number>('getMinimumBalanceForRentExemption', [165])
  if (rent > 2500000) throw new Error('Unexpected rent requirement.')
  if (balance.value < rent + 5000) {
    console.log(
      'Rent wallet',
      payer.address,
      'has',
      balance.value,
      'lamports. Requires',
      rent + 5000,
      'Devnet lamports.',
    )
    process.exitCode = 2
    return
  }
  const create = await getCreateAssociatedTokenIdempotentInstructionAsync({
    payer,
    ata,
    owner,
    mint: address(WSOL),
  })
  const tx = transactionMessage(payer.address, await latestBlockhash(), crypto.randomUUID(), [
    create,
  ])
  const signed = await partiallySignTransaction([payer.keyPair], tx)
  const wire = getBase64EncodedWireTransaction(signed)
  const signature = await rpc<string>('sendTransaction', [
    wire,
    { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 2 },
  ])
  console.log('Devnet account setup submitted', signature)
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const status = await rpc<{ value: ({ err: unknown; confirmationStatus: string } | null)[] }>(
      'getSignatureStatuses',
      [[signature]],
    )
    if (status.value[0]?.err) throw new Error('Setup failed.')
    if (['confirmed', 'finalized'].includes(status.value[0]?.confirmationStatus ?? '')) {
      await outputBalance(owner)
      console.log('Wrapped SOL account ready', ata)
      return
    }
  }
  throw new Error('Check the submitted signature before retrying.')
}

setup().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
