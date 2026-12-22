'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { ActivityCenter } from '../agent/activity-center'
import { ArrowUpRight, PanelRightOpen } from 'lucide-react'
import { useWallet } from '@/hooks/useWallet'
import { useResearch } from '@/hooks/useResearch'
import type { Run, Dashboard } from '@/types/type'
import { Dialog } from '../ui/dialog'
import { AgentBudget } from '../wallet/agent-budget'
import { ShieldCheck } from 'lucide-react'
import { WalletButton } from '../wallet/wallet-button'
import { WalletMenu } from '../wallet/wallet-menu'
import { Conversation } from './conversation'
import { useSwap } from '@/hooks/useSwap'
import { WalletOverview } from './wallet-overview'
import { WalletReportPanel } from './wallet-report'

export function ResearchDesk() {
  const container = useRef<HTMLDivElement>(null)
  const wallet = useWallet(container, true)
  const research = useResearch()
  const { data, waiting } = research
  const [panel, setPanel] = useState<'help' | 'wallet' | 'budget' | 'activity' | null>(null)
  const [showActivity, setShowActivity] = useState(false)
  const swaps = useSwap(wallet, !!data)
  const [account, setAccount] = useState<Dashboard | null>(null)
  const credits = account?.balance ?? null
  const [answers, setAnswers] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const disabled = Boolean(busy || wallet.restoring || !data)
  const problem = error || research.problem || wallet.error

  const run: Run = async (label, action) => {
    if (busy) return
    setPanel((current) => (current === 'activity' ? current : null))
    setError('')
    setBusy(label)
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not complete the request.')
    } finally {
      setBusy('')
    }
  }

  const connect = () => run('Opening 1Shot Wallet…', wallet.connect)
  return (
    <>
      <div className="site research" data-activity={panel === 'activity' || undefined}>
        <div className="daylight" aria-hidden="true">
          <div />
        </div>
        <header>
          <Link className="brand" href="/">
            <i />
            Refill
          </Link>
          <nav>
            <button onClick={() => setPanel('help')}>How it works</button>
            <button
              className="budget-button"
              aria-label="Agent budget"
              title="Agent budget"
              disabled={!account || !!busy || !!swaps.busy}
              onClick={() => setPanel('budget')}
            >
              <ShieldCheck size={17} />
              <span>
                {account?.pending
                  ? 'Confirming…'
                  : account?.budget
                    ? account.budget.paused
                      ? 'Paused'
                      : account.budget.expired
                        ? 'Expired'
                        : account.budget.remaining / 1e6 + ' USDC left'
                    : 'Agent budget'}
              </span>
            </button>
            <button
              className="activity-toggle"
              aria-label="Agent activity"
              title="Agent activity"
              aria-expanded={panel === 'activity'}
              onClick={() => setPanel(panel === 'activity' ? null : 'activity')}
            >
              <PanelRightOpen size={16} />
              <span>Activity</span>
              {(swaps.strategies.length > 0 || waiting || account?.pending || account?.active) && (
                <i />
              )}
            </button>
            <WalletOverview
              wallet={wallet}
              ready={!!data}
              confirming={
                !!account?.pending ||
                !!account?.active ||
                panel === 'activity' ||
                swaps.strategies.length > 0 ||
                waiting
              }
              credits={credits}
              onCredits={setAccount}
              revision={
                answers +
                '-' +
                swaps.swap?.state +
                '-' +
                swaps.strategies.map((s) => s.id + s.state + s.fills?.length).join() +
                '-' +
                data?.run?.state +
                '-' +
                data?.run?.steps.filter((step) => step.signature).length
              }
            />
            <WalletButton
              wallet={wallet}
              busy={!!busy || !!swaps.busy}
              onClick={() => {
                setShowActivity(false)
                return wallet.address ? setPanel('wallet') : connect()
              }}
            />
          </nav>
        </header>
        <Conversation
          receipts={account?.activity?.receipts}
          auto={!!account?.active}
          pending={!!account?.pending}
          openBudget={() => setPanel('budget')}
          openActivity={() => setPanel('activity')}
          budget={account?.budget}
          credits={credits}
          refreshCredits={() => setAnswers((n) => n + 1)}
          wallet={wallet}
          swaps={swaps}
          research={research}
          disabled={disabled}
          connect={connect}
          busy={busy}
          problem={problem}
          run={run}
          clear={() => setError('')}
        />
        <footer>
          <span className="network">
            <i />
            Solana Devnet
          </span>
          <a
            href="https://1shotapi.com/docs/relayer/get-started/solana"
            target="_blank"
            rel="noreferrer"
          >
            Powered by <b>1Shot API</b>
            <ArrowUpRight size={14} />
          </a>
        </footer>
      </div>
      <div ref={container} />
      {panel === 'activity' ? (
        <ActivityCenter
          account={account}
          strategies={swaps.strategies}
          failures={swaps.failures}
          research={data?.run}
          locked={!!swaps.busy}
          close={() => setPanel(null)}
          onBudget={() => setPanel('budget')}
          stop={(id) => {
            void swaps.action('stop', undefined, id)
            setPanel(null)
          }}
        />
      ) : (
        panel && (
          <Dialog
            title={
              panel === 'budget'
                ? 'Agent budget'
                : panel === 'help'
                  ? 'How it works'
                  : 'Your wallet'
            }
            close={() => setPanel(null)}
          >
            {panel === 'budget' ? (
              account && (
                <AgentBudget
                  account={account}
                  wallet={wallet}
                  connect={connect}
                  run={run}
                  update={setAccount}
                />
              )
            ) : panel === 'wallet' ? (
              <>
                <WalletMenu
                  wallet={wallet}
                  run={run}
                  connect={connect}
                  autoRefill={!!account?.active}
                />
                <button className="light" disabled={!account} onClick={() => setPanel('budget')}>
                  Agent budget
                </button>
                <button className="wallet-help" onClick={() => setPanel('help')}>
                  How it works
                </button>
                <details className="receipt-drawer">
                  <summary onClick={() => setShowActivity(true)}>
                    Activity &amp; permissions
                  </summary>
                  {showActivity && (
                    <WalletReportPanel
                      key={wallet.address}
                      wallet={wallet}
                      credits={credits}
                      aiEnabled={!!data?.aiEnabled}
                      onAnswer={() => setAnswers((n) => n + 1)}
                    />
                  )}
                </details>
              </>
            ) : (
              <>
                <p>
                  Open your wallet menu and select Activity & permissions for the last five Devnet
                  USDC transactions. Each receipt opens in Solana Explorer. The displayed allowance
                  is part of your USDC balance. API credits belong to this browser session.
                </p>
                {data?.aiEnabled && (
                  <p>
                    AI explanations cost one credit per complete answer. They use OpenAI and cannot
                    sign or submit payments.
                  </p>
                )}
                <b>Tools and credits</b>
                <p>
                  Balances and the 1-hour SOL chart are free. A longer chart costs 1 credit and a
                  wallet report costs 2. These are Refill demo prices for public data. OpenRouter
                  can select read tools using your question. Wallet results stay out of model
                  messages.
                </p>
                <p>
                  Choose Agent budget to share one USDC allowance across swaps, credit packs and
                  sample research. Select the actions, payment recipient and expiry. Auto-refill is
                  optional. It buys 10 credits for 1 Devnet USDC plus a fee at 2 credits or less.
                  Pause stops future submissions. Revoke to remove the on-chain permission.
                </p>
                <b>Planning a swap</b>
                <p>
                  Try “Swap in 2 minutes” or “Swap if SOL drops 5% within 10 minutes”. Standard
                  commands run locally.{' '}
                  {data?.chatEnabled &&
                    'Free-form questions go to OpenRouter with up to four recent messages, the current plan and quote amounts. Keep secrets and addresses out of chat. The model can suggest a plan but cannot sign or submit it.'}{' '}
                  A price drop refers to the effective price in the two Devnet pools, measured from
                  the best preview. You need an existing wrapped SOL account.
                </p>
                <p>
                  Try “Swap 0.25 USDC for WSOL now”. Standard pays SOL, Relayer pays the fee in USDC
                  and Autonomous supports scheduled swaps. Use a shared budget to run several
                  strategies. Keep the server running. The agent can run after you close this page.
                  Stop it before submission and close remaining permissions in the chat. Approval
                  fees are separate.
                </p>
                <b>Research tasks</b>
                <ol>
                  <li>
                    Ask about the sample wallet, token prices or projects. A local classifier
                    chooses services. Planning is free.
                  </li>
                  <li>
                    Review the cap and recipient. Connect a funded 1Shot Wallet and approve the
                    agent once on Solana Devnet.
                  </li>
                  <li>
                    The agent pays through 1Shot, checks each receipt and unlocks the result. It
                    continues if you close the tab while the server is running. Revoke any remaining
                    allowance afterward.
                  </li>
                </ol>
                <p>
                  Helius, Jupiter and Firecrawl use simulated data and prices here. Your second
                  wallet receives the service payments. The research question stays on this server.
                  Wallet addresses and payments are public.
                </p>
                <Link className="light" href="/credits">
                  Open API credits workshop
                </Link>
              </>
            )}
          </Dialog>
        )
      )}
    </>
  )
}
