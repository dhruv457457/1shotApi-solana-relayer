'use client'
import { useEffect, useState } from 'react'
import { CreditCard } from "./credit-card"
async function requestBalance(method: 'GET' | 'POST') {
  const response = await fetch('/api/credits', { method })
  const data = await response.json()

  if (!response.ok) {
    throw new Error(data.error ?? 'Could not load credits')
  }

  return data.balance as number
}
export function CreditDashboard(){
const [balance, setBalance] = useState<number | null>(null)
const [pending, setPending] = useState(false)
const [error, setError] = useState('')
useEffect(() => {
  requestBalance('GET')
    .then(setBalance)
    .catch((error: Error) => setError(error.message))
}, [])
async function handleRequest() {
  setPending(true)
  setError('')

  try {
    setBalance(await requestBalance('POST'))
  } catch (error) {
    setError(error instanceof Error ? error.message : 'Request failed')
  } finally {
    setPending(false)
  }
}
    return(
        <>
       {balance === null ? (
  !error && <p>Loading credits…</p>
) : (
  <CreditCard balance={balance} refillAt={2} />
)}
{error && <p role="alert">{error}</p>}
        <button
         type="button"
        disabled={balance === null || balance === 0 || pending}
onClick={handleRequest}
        className="mt-4 rounded-lg bg-slate-100 px-4 py-2 text-slate-950 disabled:opacity-50"
        >
            Simulate API request
        </button>
        </>

    )
}