import { requiresAgent, inputLabel, parseAmount, type Strategy } from '@/lib/swap/strategy'
import { modes, type Mode } from '@/lib/swap/state'

const descriptions = {
  standard: 'Sign once per swap. Your wallet pays the Solana network fee in SOL.',
  relayer: 'Sign once per swap. 1Shot pays SOL and collects USDC in the same transaction.',
  autonomous:
    'Let the agent execute within a capped USDC allowance. Schedules can share one budget.',
}
export function SwapOptions({
  plan,
  amount,
  mode,
  select,
  edit,
  disabled,
}: {
  plan: Strategy
  amount: string
  mode: Mode
  select: (mode: Mode) => void
  edit: (value: string) => void
  disabled: boolean
}) {
  const timed = requiresAgent(plan)
  const invalid = !validAmount(amount)
  return (
    <fieldset className="glass swap-options" disabled={disabled} aria-label="Swap settings">
      <div className="data-line">
        <label htmlFor="amount">{plan.cycles ? 'USDC per swap' : 'You swap'}</label>
        <div className="amount-box">
          <input
            id="amount"
            inputMode="decimal"
            maxLength={21}
            autoComplete="off"
            value={amount}
            placeholder={inputLabel(plan)}
            aria-invalid={!!amount && invalid}
            onChange={(event) => edit(event.target.value)}
          />
          USDC
        </div>
      </div>
      {amount && invalid && (
        <small role="alert">Enter a positive amount with up to six decimal places.</small>
      )}
      <div className="mode-options">
        {modes.map((item) => (
          <button
            type="button"
            key={item}
            disabled={(timed && item !== 'autonomous') || (item === 'standard' && !!plan.maxFee)}
            aria-pressed={mode === item}
            onClick={() => select(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <small>
        {descriptions[mode]} {timed ? 'Only Autonomous supports timers and price conditions.' : ''}
      </small>
    </fieldset>
  )
}

export function validAmount(value: string) {
  try {
    return parseAmount(value) > 0
  } catch {
    return false
  }
}
