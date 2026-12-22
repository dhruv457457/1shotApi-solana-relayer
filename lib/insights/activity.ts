import type { ActivityReport, ActivityRow, Days } from './tools'
import { TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { getFeeAccounts } from '../1shot/relayer'
import { CPMM, pools } from '../swap/config'
import { formatUsdc } from '../config'
import { RpcRateLimit, rpc, tokenAccount, USDC } from '../solana/devnet'
import type { FeeAccounts, Receipt, WalletActivity, WalletReport } from '@/types/type'

type Balance = { accountIndex: number; mint: string; uiTokenAmount: { amount: string } }
type Transaction = Receipt & {
  meta: {
    innerInstructions?: {
      index: number
      instructions: Receipt['transaction']['message']['instructions']
    }[]
    preTokenBalances?: Balance[]
    postTokenBalances?: Balance[]
  }
}

type Entry = { signature: string; blockTime: number | null; err: unknown }

// Measure the actual USDC change, even when there are several transfers in one receipt.
export function describe(
  entry: Entry,
  tx: Transaction,
  source: string,
  relay?: FeeAccounts,
): WalletActivity | null {
  const { accountKeys, instructions } = tx.transaction.message
  const index = accountKeys.findIndex((key) => key.pubkey === source)
  if (index < 0 || !tx.meta || tx.meta.err) return null
  const amount = (balances?: Balance[]) =>
    balances?.find((b) => b.accountIndex === index && b.mint === USDC)?.uiTokenAmount.amount
  const before = amount(tx.meta.preTokenBalances)
  const after = amount(tx.meta.postTokenBalances)
  if (before === undefined && after === undefined) return null
  const delta = BigInt(after ?? 0) - BigInt(before ?? 0)

  let fee = 0n
  let outgoing = 0n
  let kind = delta > 0n ? 'Received' : delta < 0n ? 'Sent' : 'Account update'
  for (const ix of instructions) {
    if (ix.programId !== TOKEN_PROGRAM_ADDRESS || !ix.parsed || typeof ix.parsed === 'string')
      continue
    const { type, info } = ix.parsed
    if (info.source !== source) continue
    if (type === 'approveChecked' || type === 'approve') kind = 'Allowance approved'
    if (type === 'revoke') kind = 'Allowance revoked'
    if (type !== 'transferChecked' || info.mint !== USDC || !info.tokenAmount) continue
    const units = BigInt(info.tokenAmount.amount)
    outgoing += units
    if (
      relay &&
      accountKeys[0]?.pubkey === relay.feePayer &&
      info.destination === relay.feeReceiver
    )
      fee += units
  }
  for (const group of tx.meta.innerInstructions ?? []) {
    if (instructions[group.index]?.programId !== CPMM) continue
    for (const ix of group.instructions) {
      if (
        ix.programId !== TOKEN_PROGRAM_ADDRESS ||
        !ix.parsed ||
        typeof ix.parsed === 'string' ||
        ix.parsed.type !== 'transferChecked'
      )
        continue
      const { info } = ix.parsed
      if (
        info.source === source &&
        info.mint === USDC &&
        info.tokenAmount &&
        pools.some((p) => p.input === info.destination)
      ) {
        outgoing += BigInt(info.tokenAmount.amount)
        kind = 'Raydium swap'
      }
    }
  }
  // Only attribute a fee when both 1Shot addresses match and every outgoing unit reconciles.
  const matched = fee > 0n && outgoing === -delta
  return {
    signature: entry.signature,
    time: entry.blockTime,
    kind,
    change: delta < 0n ? '-' + formatUsdc(-delta) : formatUsdc(delta),
    fee: matched ? formatUsdc(fee) : null,
    sent: matched ? formatUsdc(outgoing - fee) : null,
  }
}

// Only cache public parsed receipts. Recheck the signature list on each refresh.
const recent = new Map<string, { row: WalletActivity; expires: number }>()

export function feeTotal(rows: WalletActivity[]) {
  let total = 0n
  for (const { fee } of rows) {
    if (fee === null) continue
    const [whole, fraction = ''] = fee.split('.')
    total += BigInt(whole + fraction.padEnd(6, '0'))
  }
  return formatUsdc(total)
}

export async function report(owner: string): Promise<WalletReport> {
  const source = await tokenAccount(owner)
  const entries = await rpc<Entry[]>('getSignaturesForAddress', [
    source,
    { limit: 5, commitment: 'confirmed' },
  ])
  return details(source, entries)
}

async function details(source: string, entries: Entry[], step?: (message: string) => void) {
  const successful = entries.filter((entry) => !entry.err)
  const cached = (entry: Entry) => recent.get(source + ':' + entry.signature)
  const needsRead = (entry: Entry) => (cached(entry)?.expires ?? 0) <= Date.now()
  const relay = successful.some(needsRead)
    ? await getFeeAccounts(USDC).catch(() => undefined)
    : undefined
  async function read(entry: Entry) {
    try {
      if (!needsRead(entry)) return cached(entry)!.row
      const tx = await rpc<Transaction | null>('getTransaction', [
        entry.signature,
        {
          encoding: 'jsonParsed',
          commitment: 'confirmed',
          maxSupportedTransactionVersion: 0,
        },
      ])
      const row = tx && describe(entry, tx, source, relay)
      if (row && relay) {
        if (recent.size >= 200) recent.delete(recent.keys().next().value!)
        recent.set(source + ':' + entry.signature, { row, expires: Date.now() + 300000 })
      }
      return row
    } catch (error) {
      return error instanceof RpcRateLimit ? error : null
    }
  }
  const rows: (WalletActivity | null)[] = []
  let reads = 0
  for (let i = 0; i < successful.length; i += 3) {
    const batch = successful.slice(i, i + 3)
    const count = batch.filter(needsRead).length
    // Pace the shared public Devnet endpoint. Custom RPCs use their own rate limits.
    if (step && !process.env.SOLANA_DEVNET_RPC && reads + count > 9) {
      step(
        'Checked ' +
          i +
          ' of ' +
          successful.length +
          ' receipts · waiting 12s for the next RPC window',
      )
      await new Promise((resolve) => setTimeout(resolve, 12000))
      reads = 0
    }
    reads += count
    const values = await Promise.all(batch.map(read))
    const limited = values.find((v) => v instanceof RpcRateLimit)
    if (limited && step) {
      step('Devnet rate limit · retrying in ' + limited.seconds + 's')
      await new Promise((resolve) => setTimeout(resolve, limited.seconds * 1000 + 250))
      for (const [index, value] of values.entries()) {
        if (value instanceof RpcRateLimit) values[index] = await read(batch[index])
      }
    }
    rows.push(...values.map((value) => (value instanceof RpcRateLimit ? null : value)))
  }
  if (rows.length && rows.every((row) => !row))
    throw new Error('Devnet could not return recent receipts. Try again shortly.')
  const available = rows.filter((row) => row !== null)
  return {
    rows: available,
    verifiedFees: feeTotal(available),
    missing: entries.length - available.length,
    checkedAt: Date.now(),
  }
}

const day = 86400000
export function summarize(
  owner: string,
  days: Days,
  checkedAt: number,
  wallet: Entry[],
  token: Entry[],
  receipts: WalletActivity[],
): ActivityReport {
  const start = Math.floor(checkedAt / day) * day - (days - 1) * day
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(start + i * day).toISOString().slice(0, 10),
  )
  const lookup = new Map(receipts.map((row) => [row.signature, row]))
  const entries = new Map([...wallet, ...token].map((entry) => [entry.signature, entry]))
  const rows: ActivityRow[] = []
  let net = 0n
  for (const entry of entries.values()) {
    if (!entry.blockTime || entry.blockTime * 1000 < start || entry.blockTime * 1000 > checkedAt)
      continue
    const detail = lookup.get(entry.signature)
    if (detail) {
      const [whole, fraction = ''] = detail.change.replace('-', '').split('.')
      net += BigInt(whole + fraction.padEnd(6, '0')) * (detail.change.startsWith('-') ? -1n : 1n)
    }
    rows.push({
      signature: entry.signature,
      time: entry.blockTime * 1000,
      failed: !!entry.err,
      detail,
    })
  }
  rows.sort((a, b) => b.time - a.time)
  const partial = [wallet, token].some(
    (list) =>
      list.some((e) => !e.blockTime) ||
      (list.length === 500 && list[499].blockTime! * 1000 >= start),
  )
  const tokenIds = new Set(token.map((e) => e.signature))
  const missing = rows.filter((r) => !r.failed && tokenIds.has(r.signature) && !r.detail).length
  return {
    kind: 'activity',
    owner,
    days,
    dates,
    rows,
    net: net < 0n ? '-' + formatUsdc(-net) : formatUsdc(net),
    fees: feeTotal(rows.flatMap((r) => (r.detail ? [r.detail] : []))),
    missing,
    partial,
    checkedAt,
  }
}

export async function periodReport(owner: string, days: Days, step: (message: string) => void) {
  const source = await tokenAccount(owner)
  const checkedAt = Date.now()
  const signatures = (address: string) =>
    rpc<Entry[]>('getSignaturesForAddress', [address, { limit: 500, commitment: 'confirmed' }])
  const [wallet, token] = await Promise.all([signatures(owner), signatures(source)])
  const start = Math.floor(checkedAt / day) * day - (days - 1) * day
  const relevant = token
    .filter(
      (e) =>
        !e.err && e.blockTime && e.blockTime * 1000 >= start && e.blockTime * 1000 <= checkedAt,
    )
    .slice(0, 24)
  const receipts: WalletActivity[] = []
  if (relevant.length) {
    step('Checking ' + relevant.length + ' USDC receipts')
    receipts.push(...(await details(source, relevant, step)).rows)
  }
  step('Deduplicating transactions and totaling verified fees')
  return summarize(owner, days, checkedAt, wallet, token, receipts)
}
