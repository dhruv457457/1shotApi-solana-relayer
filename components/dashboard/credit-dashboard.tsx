'use client'

import { useRef, useState } from 'react'
import { useCredits } from '@/hooks/useCredits'
import { useWallet } from '@/hooks/useWallet'
import { CREDITS_PER_PACK } from '@/lib/config'
import type { CreditDashboardProps, Panel, Run } from '@/types/type'

import { Dialog } from '../ui/dialog'
import { HowItWorks } from '../ui/how-it-works'
import { WorkshopLayout } from '../ui/layout'
import { WalletButton } from '../wallet/wallet-button'
import { WalletMenu } from '../wallet/wallet-menu'
import { Activity } from './activity'
import { AgentBudget } from '../wallet/agent-budget'
import { Checkout } from './checkout'
import { CreditCard } from './credit-card'
import { Status } from './status'

const titles = {
  help: 'How it works',
  buy: `Buy ${CREDITS_PER_PACK} credits`,
  auto: 'Agent budget',
  activity: 'Activity',
  wallet: 'Your wallet',
}

export function CreditDashboard({ stage }: CreditDashboardProps) {
  const container = useRef<HTMLDivElement>(null)
  const wallet = useWallet(container, stage !== 'credits')
  const credits = useCredits(stage)
  const { data } = credits

  const [panel, setPanel] = useState<Panel | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const disabled = Boolean(busy || wallet.restoring || credits.waiting || !data)

  function open(next: Panel | null) {
    setPanel(next)
    setError('')
    setNotice('')
  }

  const run: Run = async (label, task, success = '') => {
    if (busy) return
    open(null)
    setBusy(label)
    try {
      await task()
      setNotice(success)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Request failed. Please retry.')
    } finally {
      setBusy('')
    }
  }

  function connect() {
    return run('Opening 1Shot Wallet…', wallet.connect, 'Wallet connected on Devnet.')
  }

  function showWallet() {
    if (!wallet.address) return connect()
    open('wallet')
    void wallet.refresh()
  }

  function dismiss() {
    if (error) return setError('')
    if (wallet.error) return wallet.dismiss()
    if (credits.problem) return location.reload()
    if (data?.error) return run('Pausing…', credits.pause)
  }

  const walletActions = { wallet, connect, run }
  const status = { credits, busy, notice, error: error || wallet.error }
  const onRequest = () =>
    run('Running request…', credits.spend, '200 OK · API call complete · 1 credit used')

  const walletButton = <WalletButton wallet={wallet} busy={Boolean(busy)} onClick={showWallet} />

  return (
    <>
      <WorkshopLayout stage={stage} onHelp={() => open('help')} walletButton={walletButton}>
        <CreditCard stage={stage} data={data} busy={disabled} open={open} onRequest={onRequest} />
        <div className="status" role="status">
          <Status {...status} onDismiss={dismiss} onActivity={() => open('activity')} />
        </div>
      </WorkshopLayout>

      <div ref={container} />
      {panel && (
        <Dialog title={titles[panel]} close={() => open(null)}>
          {panel === 'help' && <HowItWorks stage={stage} />}
          {panel === 'activity' && <Activity data={data} />}
          {panel === 'wallet' && (
            <WalletMenu {...walletActions} autoRefill={Boolean(data?.active)} />
          )}
          {panel === 'auto' && data && (
            <AgentBudget account={data} {...walletActions} update={credits.setData} fromCredits />
          )}
          {panel === 'buy' && (
            <Checkout panel={panel} credits={credits} {...walletActions} disabled={disabled} />
          )}
        </Dialog>
      )}
    </>
  )
}
