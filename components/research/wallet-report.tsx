import { useEffect, useState } from 'react'
import { ArrowUpRight, RefreshCw, Sparkles } from 'lucide-react'
import Link from 'next/link'
import type { WalletReport, WalletSession } from '@/types/type'

type Props = {
  wallet: WalletSession
  aiEnabled: boolean
  credits: number | null
  onAnswer: () => void
}

async function fetchReport(owner: string, question?: string): Promise<WalletReport> {
  const response = await fetch('/api/wallet-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner, action: question ? 'explain' : 'read', question }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Unable to read Devnet.')
  return result
}

export function WalletReportPanel({ wallet, aiEnabled, credits, onAnswer }: Props) {
  const [data, setData] = useState<WalletReport>()
  const [question, setQuestion] = useState('Where did my USDC go and how much did I pay in fees?')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const { address, balances } = wallet

  useEffect(() => {
    if (!address) return
    let cancelled = false
    const timer = setTimeout(() => {
      fetchReport(address)
        .then((result) => {
          if (!cancelled) {
            setData(result)
            setError('')
          }
        })
        .catch((e) => {
          if (!cancelled) setError(e.message)
        })
    }, 100)
    return () => {
      clearTimeout(timer)
      cancelled = true
    }
  }, [address, balances?.usdc])

  async function load(explain: boolean) {
    setError('')
    setPending(true)
    try {
      const result = await fetchReport(address, explain ? question.trim() : undefined)
      setData(result)
      if (result.answer) onAnswer()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not retrieve receipts.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="report">
      <div className="task-actions">
        <div>
          <strong>Recent USDC activity</strong>
          {data && data.verifiedFees !== '0' && (
            <small>{data.verifiedFees} USDC in verified 1Shot fees across these receipts</small>
          )}
        </div>
        <button
          onClick={() => load(false)}
          disabled={pending || (!data && !error)}
          aria-label="Refresh receipts"
        >
          <small>
            {data &&
              new Date(data.checkedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
          </small>
          <RefreshCw size={14} />
        </button>
      </div>
      {!data && !error && <p role="status">Reading Devnet receipts…</p>}
      {data && (
        <>
          {!data.rows.length && <p>No recent USDC activity on this account.</p>}
          {data.rows.map((row) => (
            <a
              className="movement"
              key={row.signature}
              href={'https://explorer.solana.com/tx/' + row.signature + '?cluster=devnet'}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                {row.kind}
                <small>
                  {row.time &&
                    new Date(row.time * 1000).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                </small>
              </span>
              <small>
                {row.fee !== null
                  ? (row.sent !== '0' ? row.sent + ' paid + ' : '') + row.fee + ' relay fee'
                  : 'Fee unverified'}
              </small>
              <b>
                {Number(row.change) > 0 ? '+' : ''}
                {row.change}
              </b>
              <ArrowUpRight size={14} />
            </a>
          ))}
          {!!data.missing && <small>{data.missing} failed or unavailable receipts omitted.</small>}
          {balances?.delegate && (
            <details>
              <summary>{balances.allowance} USDC delegated · View permission</summary>
              <small>
                This address can spend up to the remaining allowance from this account. It is
                included in your balance.
              </small>
              <small>{balances.delegate}</small>
              <Link href="/credits">
                Manage credit auto-refill <ArrowUpRight size={13} />
              </Link>
            </details>
          )}
          {aiEnabled && (
            <form
              className="ask"
              onSubmit={(e) => {
                e.preventDefault()
                if (question.trim() && !pending && credits) void load(true)
              }}
            >
              <label>
                Ask about these receipts
                <input
                  aria-label="Wallet question"
                  maxLength={240}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </label>
              <div className="task-actions">
                <small>
                  Shares your question and amounts with OpenAI. Leave out addresses and secrets.
                </small>
                <button className="dark" disabled={pending || !question.trim() || !credits}>
                  <Sparkles size={14} />
                  {pending ? 'Working…' : 'Explain · 1 credit'}
                </button>
              </div>
              {data.answer && (
                <p className="answer" role="status">
                  {data.answer}
                </p>
              )}
            </form>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
