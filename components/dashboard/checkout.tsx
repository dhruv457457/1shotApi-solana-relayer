import { PaymentRecipient } from '../ui/payment-recipient'
import { isAddress } from '@solana/kit'
import { api } from '@/lib/client'
import { CREDITS_PER_PACK, CREDIT_PRICE, MAX_FEE, formatUsdc } from '@/lib/config'
import type { CheckoutProps } from '@/types/type'

export function Checkout({ credits, wallet, disabled, run, connect }: CheckoutProps) {
  const { data, merchant, setRecipient } = credits
  if (!data) return null
  const b = data.budget
  const delegated = b?.credits && !b.paused && !b.expired && b.owner === wallet.address
  const destination = delegated ? b.merchant : merchant
  const valid = isAddress(destination) && destination !== wallet.address
  const buy = () =>
    delegated
      ? run('Buying with agent budget…', async () =>
          credits.setData(await api({ action: 'buyFromBudget', id: b.id, buyer: wallet.address })),
        )
      : run('Waiting for wallet approval…', () => credits.purchase('buy', wallet))
  return (
    <>
      <p>
        {CREDITS_PER_PACK} API credits for {formatUsdc(CREDIT_PRICE)} USDC, plus{' '}
        {delegated ? 'up to ' + formatUsdc(MAX_FEE) + ' USDC in relay fees' : 'the wallet fee'}.
        Credits arrive after confirmation.
      </p>
      {!wallet.address ? (
        <button className="dark" onClick={connect}>
          Connect 1Shot Wallet
        </button>
      ) : (
        <>
          <small>Devnet · {wallet.balances?.usdc ?? '–'} USDC available</small>
          {data.merchant ? (
            <PaymentRecipient address={destination} valid={valid} />
          ) : (
            <label>
              Merchant wallet address
              <input
                value={merchant}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="Second wallet’s Solana public address"
              />
              <small>
                {merchant && !valid
                  ? 'Use a valid address different from your wallet.'
                  : 'Use a second wallet with a Devnet USDC account.'}
              </small>
            </label>
          )}
          {delegated && (
            <small>
              {formatUsdc(BigInt(b.remaining))} USDC left in your agent budget. This spends
              immediately.
            </small>
          )}
          <button
            className="dark"
            disabled={!valid || disabled || !!(delegated && b.remaining <= Number(CREDIT_PRICE))}
            onClick={buy}
          >
            {delegated ? 'Buy with budget' : 'Review payment in wallet'}
          </button>
        </>
      )}
    </>
  )
}
