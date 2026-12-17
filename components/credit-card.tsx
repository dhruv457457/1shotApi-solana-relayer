
import { CreditCardProps } from "@/types/types";



export function CreditCard({balance,refillAt}: CreditCardProps){
  const needsRefill=balance<=refillAt;


  return(
    <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900 p-6" >
      <h2  className="text-sm text-slate-400" >  API credits</h2>
      <p   className="mt-2 text-4xl font-semibold tabular-nums" >{balance}</p>
      <p className={needsRefill ? 'mt-3 text-amber-300' : 'mt-3 text-slate-400'}>
        {needsRefill ?'Ready for a refill':`Refill at ${refillAt} credits`}</p>

    </section>
  
)
}