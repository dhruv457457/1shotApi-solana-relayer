import { PaymentRecipient } from '../ui/payment-recipient'
import { useState } from 'react'
import { isAddress } from '@solana/kit'
import { ShieldCheck, Pause, Play } from 'lucide-react'
import { api, submitWalletOrder } from '@/lib/client'
import { BUDGETS, DURATIONS, formatUsdc } from '@/lib/config'
import type { Dashboard, Policy, Run, WalletSession } from '@/types/type'

type Props = {
  account: Dashboard
  wallet: WalletSession
  run: Run
  connect: () => void
  update: (data: Dashboard) => void
  fromCredits?: boolean
}
const scopes = [
  ['swaps', 'Swap USDC for WSOL', 'Custom amounts · up to 0.02 USDC in relay fees per swap'],
  ['research', 'Pay for sample research', 'Devnet payments to the selected recipient'],
  ['credits', 'Buy credit packs', '10 credits for 1 USDC plus up to 0.05 in fees'],
  ['auto', 'Auto-refill', 'Buy a pack at 2 credits or fewer, even with this tab closed'],
] as const
const units = (value: number) => formatUsdc(BigInt(value))
export function AgentBudget({ account, wallet, run, connect, update, fromCredits = false }: Props) {
  const b = account.budget
  const [editing, setEditing] = useState(!b)
  const [policy, setPolicy] = useState<Policy>({
    amount: b?.amount ?? (fromCredits ? 5_000_000 : 1_000_000),
    hours: b?.hours ?? 24,
    swaps: b?.swaps ?? !fromCredits,
    research: b?.research ?? false,
    credits: b?.credits ?? fromCredits,
    auto: b?.auto ?? false,
  })
  const [recipient, setRecipient] = useState(account.merchant)
  const owner = wallet.address
  const merchant = recipient.trim()
  const needsMerchant = policy.research || policy.credits
  const wrongOwner = !!account.owner && account.owner !== owner
  const validMerchant = !needsMerchant || (isAddress(merchant) && merchant !== owner)
  const foreign =
    wallet.balances?.delegate && wallet.balances.delegate !== b?.delegate && !(!b && account.owner)
  const expired = b?.expired
  const remaining =
    b && wallet.balances && !wrongOwner
      ? Math.min(
          b.remaining / 1e6,
          wallet.balances.delegate === b.delegate ? wallet.balances.allowance : 0,
        )
      : undefined
  const funded = !!wallet.balances && wallet.balances.usdc >= policy.amount / 1e6
  const valid =
    !!owner &&
    !wrongOwner &&
    funded &&
    !account.pending &&
    !foreign &&
    validMerchant &&
    (policy.research || policy.swaps || policy.credits) &&
    (!policy.credits || policy.amount > 1_000_000)
  const change = (key: 'swaps' | 'credits' | 'auto' | 'research') => {
    const next = { ...policy, [key]: !policy[key] }
    if (!next.credits) next.auto = false
    setPolicy(next)
  }
  function control(action: 'pause' | 'resume' | 'clear') {
    return run('Updating agent…', async () => update(await api({ action, id: b?.id })))
  }
  function sign(kind: 'approve' | 'revoke') {
    return run('Confirm in 1Shot Wallet…', async () => {
      const data = await submitWalletOrder({
        kind,
        buyer: owner,
        merchant,
        policy: kind === 'approve' ? policy : undefined,
        sign: wallet.sign,
      })
      update(data)
    })
  }
  return (
    <div className="agent-settings">
      {account.pending && <small role="status">Checking Devnet confirmation…</small>}
      {account.error && <small role="alert">{account.error}</small>}
      {b && (
        <section>
          <div className="data-line">
            <strong>
              {expired ? 'Expired' : b.paused ? 'Paused' : !b.remaining ? 'Spent' : 'Enabled'}
            </strong>
            <small>Solana Devnet</small>
          </div>
          <div className="budget-amount">
            {units(b.remaining)} <small>of {units(b.amount)} USDC left</small>
          </div>
          <progress max={b.amount} value={b.remaining} aria-label="Remaining agent budget" />
          <small>
            App limit ends {new Date(b.expires).toLocaleString()}. Submitted amounts include fees
            and stay reserved if confirmation is uncertain.
          </small>
          {remaining !== undefined && (
            <small>
              On-chain allowance ·{' '}
              {wallet.balances?.delegate === b.delegate ? wallet.balances.allowance : 0} USDC
            </small>
          )}
          <details>
            <summary>Permissions &amp; recipient</summary>
            {scopes.map(([key, title]) => b[key] && <small key={key}>✓ {title}</small>)}
            <small>Owner · {b.owner}</small>
            <small>Delegate · {b.delegate}</small>
            {(b.research || b.credits) && <small>Recipient · {b.merchant}</small>}
          </details>
        </section>
      )}
      {wrongOwner && owner && (
        <small role="alert">Reconnect the wallet that approved this budget.</small>
      )}
      {foreign && (
        <small role="alert">
          Another delegate is active. Refill won’t replace it. Revoke it in the original app first.
        </small>
      )}
      {b && !editing && (
        <>
          <small>
            Pause and expiry stop new submissions in Refill. Already submitted transactions can
            settle. Only revocation removes the remaining on-chain permission.
          </small>
          {!expired && b.remaining > 0 && (
            <button
              className="light"
              disabled={account.pending || (b.paused && (wrongOwner || !owner || !remaining))}
              onClick={() => control(b.paused ? 'resume' : 'pause')}
            >
              {b.paused ? <Play size={15} /> : <Pause size={15} />}{' '}
              {b.paused ? 'Resume agent' : 'Pause agent'}
            </button>
          )}
          {owner && !wrongOwner && (
            <>
              <button
                className="dark"
                disabled={account.pending || !!foreign}
                onClick={() => setEditing(true)}
              >
                Change or renew budget
              </button>
              {wallet.balances && wallet.balances.delegate !== b.delegate ? (
                <button
                  className="light"
                  disabled={account.pending}
                  onClick={() => control('clear')}
                >
                  Clear inactive budget
                </button>
              ) : (
                <button className="light" disabled={account.pending} onClick={() => sign('revoke')}>
                  Revoke in wallet
                </button>
              )}
            </>
          )}
        </>
      )}
      {editing && (
        <>
          <div>
            <b>Spending limit</b>
            <div className="budget-options">
              {BUDGETS.map((n) => (
                <button
                  key={n}
                  aria-pressed={policy.amount === n * 1e6}
                  onClick={() => setPolicy({ ...policy, amount: n * 1e6 })}
                >
                  {n} USDC
                </button>
              ))}
            </div>
          </div>
          {owner && wallet.balances && !funded && (
            <small role="alert">
              Your wallet has {wallet.balances.usdc} Devnet USDC. Choose a smaller cap or fund it
              first.
            </small>
          )}
          <div>
            <b>Duration</b>
            <div className="budget-options">
              {DURATIONS.map((hours) => (
                <button
                  key={hours}
                  aria-pressed={policy.hours === hours}
                  onClick={() => setPolicy({ ...policy, hours })}
                >
                  {hours}h
                </button>
              ))}
            </div>
          </div>
          <div>
            {scopes.map(([key, title, hint]) => (
              <label key={key} className="scope">
                <input
                  type="checkbox"
                  checked={policy[key]}
                  disabled={key === 'auto' && !policy.credits}
                  onChange={() => change(key)}
                />
                <span>
                  {title}
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </div>
          {policy.credits && policy.amount <= 1e6 && (
            <small role="alert">Choose 5 or 10 USDC to cover a pack plus its relay fee.</small>
          )}
          {policy.auto && account.balance <= 2 && (
            <small role="alert">
              You have {account.balance} credits. Approval will trigger a refill immediately.
            </small>
          )}
          {needsMerchant && process.env.NEXT_PUBLIC_MERCHANT_ADDRESS && (
            <PaymentRecipient address={merchant} valid={validMerchant} />
          )}
          {needsMerchant && !process.env.NEXT_PUBLIC_MERCHANT_ADDRESS && (
            <label>
              Payment recipient
              <input
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="Second wallet’s Devnet address"
              />
              <small>
                {merchant && !validMerchant
                  ? 'Enter a valid address different from your wallet.'
                  : 'This wallet must already have a Devnet USDC account.'}
              </small>
            </label>
          )}
          <small>
            {b ? 'Replaces the remaining allowance. ' : ''}One signature allows this server’s
            delegate to transfer or burn up to {units(policy.amount)} USDC. Only the amount is
            enforced on-chain. Refill enforces timing, actions and recipients. Wallet approval and
            revocation fees are separate.
          </small>
          {owner && (
            <button className="dark" disabled={!valid} onClick={() => sign('approve')}>
              <ShieldCheck size={16} />
              Approve {units(policy.amount)} USDC in wallet
            </button>
          )}
          {b && (
            <button className="light" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </>
      )}
      {!owner && (
        <button className="dark" onClick={connect}>
          Connect 1Shot Wallet
        </button>
      )}
    </div>
  )
}
