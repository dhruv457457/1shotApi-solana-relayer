// Reference data only. Nothing in the swap worker reads this endpoint.
export async function ticker() {
  const response = await fetch('https://api.exchange.coinbase.com/products/SOL-USD/ticker', {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
  if (!response.ok) throw new Error()
  const ticker = await response.json()
  const price = Number(ticker.price)
  const time = Date.parse(ticker.time)
  const age = Date.now() - time
  if (
    typeof ticker.price !== 'string' ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(time) ||
    age > 120000 ||
    age < -10000
  )
    throw new Error()
  return { price, time }
}

export async function solMarketPrice() {
  try {
    const { price, time } = await ticker()
    const timestamp = new Date(time).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    return (
      'SOL last traded at $' +
      price.toFixed(2) +
      ' on Coinbase (SOL/USD) at ' +
      timestamp +
      '. This is a market reference. Swap conditions use Raydium Devnet quotes.'
    )
  } catch {
    return 'I couldn’t verify a recent SOL/USD trade on Coinbase. Try again shortly. Devnet pool quotes are separate.'
  }
}
