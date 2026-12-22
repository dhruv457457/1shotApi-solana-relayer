import { ticker } from '../swap/market'
import type { Range, PriceChart } from './tools'

const windows = {
  '1H': { seconds: 60, count: 60 },
  '1D': { seconds: 900, count: 96 },
  '7D': { seconds: 3600, count: 168 },
}

export async function chart(range: Range): Promise<PriceChart> {
  const { seconds, count } = windows[range]
  const end = Date.now()
  const window =
    '&start=' +
    new Date(end - (count + 1) * seconds * 1000).toISOString() +
    '&end=' +
    new Date(end).toISOString()
  const [last, response] = await Promise.all([
    ticker(),
    fetch(
      'https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=' + seconds + window,
      {
        signal: AbortSignal.timeout(7000),
        cache: 'no-store',
        redirect: 'error',
      },
    ),
  ])
  if (!response.ok) throw new Error('Coinbase unavailable.')
  const candles: unknown = await response.json()
  if (!Array.isArray(candles)) throw new Error('Invalid price history.')
  const start = last.time - seconds * count * 1000
  const points = candles
    .flatMap((row) => {
      if (!Array.isArray(row)) return []
      const time = (Number(row[0]) + seconds) * 1000
      const price = Number(row[4])
      return Number.isFinite(price) && price > 0 && time >= start && time < last.time
        ? [{ time, price }]
        : []
    })
    .sort((a, b) => a.time - b.time)
  if (points.length < count * 0.9 || points[0].time > start + seconds * 2000)
    throw new Error('Incomplete price history.')
  return { kind: 'chart', range, points: [...points, last] }
}
