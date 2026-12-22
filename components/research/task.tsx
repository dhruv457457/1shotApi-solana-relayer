import { useState } from 'react'
import { PaymentRecipient } from '../ui/payment-recipient'
import { isAddress } from '@solana/kit'
import { ArrowUpRight, Check, LoaderCircle } from 'lucide-react'
import { catalog, inProgress, spent, usdc, type Research } from '@/lib/research/catalog'
import type { Budget } from '@/types/type'
import { ToolMark } from './composer'

const labels = {
  review: 'Review task',
  approving: 'Checking approval',
  working: 'Running task',
  sending: 'Sending payment',
  confirming: 'Confirming payment',
  done: 'Research complete',
  failed: 'Task stopped',
  revoking: 'Revoking access',
  revoked: 'Allowance closed',
}

type Props = {
  budget?: Budget
  run: Research
  question: string
  recipient: string
  address: string
  disabled: boolean
  edit: () => void
  connect: () => void
  authorize: (merchant: string, revoke: boolean) => void
}

function Receipt({ signature, label }: { signature: string; label: string }) {
  return (
    <a
      href={'https://explorer.solana.com/tx/' + signature + '?cluster=devnet'}
      target="_blank"
      rel="noreferrer"
    >
      {label}
      <ArrowUpRight size={13} />
    </a>
  )
}

export function Task({
  run,
  question,
  budget,
  recipient,
  address,
  disabled,
  edit,
  connect,
  authorize,
}: Props) {
  const [input, setInput] = useState('')
  const merchant = recipient || input.trim()
  const valid = isAddress(merchant) && merchant !== address
  const review = run.state === 'review'
  const waiting = inProgress(run)
  const canRevoke = run.approval && run.state !== 'revoked' && !waiting
  const current = run.steps.find((s) => !s.signature)
  const services = run.steps.reduce((total, s) => total + s.price, 0)

  return (
    <section className="glass task">
      <div className="task-actions">
        <strong role="status">{labels[run.state]}</strong>
        <small>{review ? run.engine : usdc(spent(run)) + ' USDC confirmed'}</small>
      </div>
      <h2>{question}</h2>
      {run.report && <p className="answer">{run.report}</p>}
      {run.steps.map((step) => (
        <div className="service" key={step.id}>
          <div className="task-actions">
            <ToolMark tool={step.tool} />
            <div>
              <b>{catalog[step.tool].name}</b>
              <small>{catalog[step.tool].summary}</small>
            </div>
            <div className="cost">
              {usdc(step.price)} USDC
              {step.fee !== undefined && <small>+ {usdc(step.fee)} fee</small>}
            </div>
            {step.signature ? (
              <Check size={16} />
            ) : (
              waiting && current === step && <LoaderCircle className="turn" size={15} />
            )}
          </div>
          {step.result && <p>{step.result}</p>}
          {step.signature && <Receipt label="Payment receipt" signature={step.signature} />}
        </div>
      ))}
      {run.error && <p role="alert">{run.error}</p>}
      {review && (
        <>
          <div className="task-actions limit">
            <span>
              {budget ? 'Maximum task cost' : 'Maximum allowance'}
              <small>Includes up to {usdc(run.cap - services)} USDC in relay fees</small>
            </span>
            <b>{usdc(run.cap)} USDC</b>
          </div>
          {recipient ? (
            <PaymentRecipient address={merchant} valid={valid} />
          ) : (
            <label>
              Service recipient
              <input
                value={input}
                spellCheck={false}
                placeholder="Second wallet’s Solana address"
                onChange={(e) => setInput(e.target.value)}
              />
              <small>
                {merchant && !valid
                  ? 'Use a valid Solana address different from the connected wallet.'
                  : 'Use a second wallet with a Devnet USDC account. It receives all service payments.'}
              </small>
            </label>
          )}
          {budget ? (
            <small>
              {budget.research
                ? 'Uses your agent budget including relay fees. No new wallet signature.'
                : 'Enable research payments in Agent budget first.'}
            </small>
          ) : (
            <>
              <details>
                <summary>What am I approving?</summary>
                <p>
                  This server can transfer up to {usdc(run.cap)} USDC from your token account. The
                  app restricts payments to this plan. The on-chain allowance limits only the total
                  amount.
                </p>
                <small>Delegate · {run.delegate}</small>
              </details>
              <small>Wallet fees for approval and revocation are separate.</small>
            </>
          )}
        </>
      )}
      {run.approval && (
        <div className="receipts">
          <Receipt label="Approval" signature={run.approval} />
          {run.revocation && <Receipt label="Revocation" signature={run.revocation} />}
        </div>
      )}
      {canRevoke && (
        <p>
          Close the remaining allowance before starting another task. Your wallet may charge a fee.
        </p>
      )}
      {!waiting && (
        <div className="task-actions bottom">
          {!canRevoke && (
            <button disabled={disabled} className="light" onClick={edit}>
              {review ? 'Edit task' : 'New task'}
            </button>
          )}
          {(review || canRevoke) &&
            (!address ? (
              <button disabled={disabled} className="dark" onClick={connect}>
                Connect wallet
              </button>
            ) : (
              <button
                className="dark"
                disabled={
                  disabled ||
                  (review
                    ? !valid ||
                      (!!budget &&
                        (!budget.research ||
                          budget.paused ||
                          address !== budget.owner ||
                          budget.remaining < run.cap))
                    : address !== run.buyer)
                }
                onClick={() => authorize(merchant, !review)}
              >
                {review ? (budget ? 'Run with budget' : 'Approve & run') : 'Revoke allowance'}
              </button>
            ))}
        </div>
      )}
      {canRevoke && address && address !== run.buyer && (
        <small>Reconnect {run.buyer} to revoke.</small>
      )}
    </section>
  )
}
