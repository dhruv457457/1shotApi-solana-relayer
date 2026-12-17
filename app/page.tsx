
import { CreditDashboard } from '../components/credit-dashboard'
import { WalletButton } from '../components/wallet-button'
export default function Home(){
  return(
    <main className="min-h-screen bg-slate-950 px-6 py-16 text-slate-50">
      <div className="mx-auto max-w-xl">
        <p className="text-sm text-slate-400">Solana Devnet</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">
          API credit Refill
        </h1>
        <WalletButton />
        <CreditDashboard />
      </div>
    </main>
  )
}