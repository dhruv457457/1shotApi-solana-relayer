import { CreditDashboard } from '@/components/dashboard/credit-dashboard'
import { stage } from '@/lib/workshop'

export default function Home() {
  return <CreditDashboard stage={stage} />
}
