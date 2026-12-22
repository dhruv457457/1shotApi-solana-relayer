import type { Dashboard, OrderReceipt, PreparedOrder, Purchase } from '@/types/type'

const receiptKey = 'refill-receipt'

export async function api<T = Dashboard>(body?: object): Promise<T> {
  const response = await fetch(
    '/api/credits',
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  )

  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not reach the credits API.')

  return data
}

// If the page refreshed after signing, retry the receipt without signing a second payment.
export async function loadCredits() {
  const saved = localStorage.getItem(receiptKey)
  if (!saved) return api()

  return submitReceipt(JSON.parse(saved))
}

export async function submitWalletOrder({ kind, buyer, merchant, sign, policy }: Purchase) {
  const order = await api<PreparedOrder>({ action: 'prepare', kind, buyer, merchant, policy })
  const signature = await sign(order.message)

  const receipt: OrderReceipt = { action: 'receipt', id: order.id, signature }
  localStorage.setItem(receiptKey, JSON.stringify(receipt))

  return submitReceipt(receipt)
}

async function submitReceipt(receipt: OrderReceipt) {
  const data = await api(receipt)
  localStorage.removeItem(receiptKey)
  return data
}
