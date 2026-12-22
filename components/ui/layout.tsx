import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import type { WorkshopLayoutProps } from '@/types/type'

export function WorkshopLayout({ stage, onHelp, walletButton, children }: WorkshopLayoutProps) {
  return (
    <div className="site">
      <div className="daylight" aria-hidden="true">
        <div />
      </div>
      <header>
        <Link className="brand" href="/" aria-label="Refill home">
          <i />
          Refill
        </Link>
        <nav>
          <button onClick={onHelp}>How it works</button>
          <a
            href="https://1shotapi.com/docs/relayer/get-started/solana"
            target="_blank"
            rel="noreferrer"
          >
            Docs <ArrowUpRight size={14} />
          </a>

          {stage !== 'credits' && walletButton}
        </nav>
      </header>

      <main>
        <h1>
          API credits <em>{stage === 'agent' ? 'on autopilot.' : 'on Solana.'}</em>
        </h1>
        <p className="intro">
          {stage === 'credits'
            ? 'Try the API. Each request uses one credit.'
            : 'Pay for credits and network fees in USDC. No SOL required.'}
        </p>

        {children}
      </main>

      <footer>
        <span className="network">
          <i />
          Solana Devnet
        </span>
        <a href="https://1shotapi.com/" target="_blank" rel="noreferrer">
          Powered by <b>1Shot API</b> <ArrowUpRight size={14} />
        </a>
      </footer>
    </div>
  )
}
