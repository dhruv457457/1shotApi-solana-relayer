import { useId, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { PriceChart, Range } from '@/lib/insights/tools'

function clock(time: number, range: Range) {
  return new Date(time).toLocaleString('en-US', {
    month: range === '7D' ? 'short' : undefined,
    day: range === '7D' ? 'numeric' : undefined,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  })
}

export function Market({
  data,
  disabled,
  load,
}: {
  data: PriceChart
  disabled: boolean
  load: (range: Range) => void
}) {
  const gradient = useId()
  const [cursor, setCursor] = useState<number>()
  const { points, range } = data
  const last = points.length - 1
  const current = points[cursor ?? last]
  const delta = (current.price / points[0].price - 1) * 100
  const low = Math.min(...points.map((p) => p.price))
  const high = Math.max(...points.map((p) => p.price))
  const x = (t: number) => 4 + (592 * (t - points[0].time)) / (points[last].time - points[0].time)
  const y = (p: number) => (high === low ? 74 : 138 - (126 * (p - low)) / (high - low))
  const path = points
    .map(({ price, time }, i) => (i ? 'L' : 'M') + x(time) + ' ' + y(price))
    .join(' ')
  const stamp = clock(current.time, range) + ' UTC'
  return (
    <>
      <div className="data-line">
        <strong className="asset">
          <i aria-hidden="true" />
          Solana <small>SOL / USD</small>
        </strong>
        <button className="soft-btn" disabled={disabled} onClick={() => load('1H')}>
          <RefreshCw size={13} /> Latest
        </button>
      </div>
      <div className="data-line price-readout">
        <strong>${current.price.toFixed(2)}</strong>
        <span className={delta < 0 ? 'loss' : 'gain'}>
          {delta > 0 ? '+' : ''}
          {delta.toFixed(2)}%
        </span>
        <small>{stamp}</small>
      </div>
      <div
        className="plot"
        onPointerLeave={() => setCursor(undefined)}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const target = ((event.clientX - rect.left) * 600) / rect.width
          setCursor(
            points.reduce(
              (best, p, i) =>
                Math.abs(x(p.time) - target) < Math.abs(x(points[best].time) - target) ? i : best,
              0,
            ),
          )
        }}
      >
        <svg viewBox="0 0 600 156" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#547e65" stopOpacity=".32" />
              <stop offset="1" stopColor="#709477" stopOpacity=".02" />
            </linearGradient>
          </defs>
          {[14, 76, 138].map((v) => (
            <path key={v} d={'M0 ' + v + 'H600'} stroke="var(--line)" strokeDasharray="3 5" />
          ))}
          <path d={path + 'L596 156H4Z'} fill={'url(#' + gradient + ')'} />
          <path
            d={path}
            fill="none"
            stroke="#35634f"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path d={'M' + x(current.time) + ' 0V156'} stroke="#587062" strokeDasharray="3 3" />
        </svg>
        <i style={{ left: x(current.time) / 6 + '%', top: y(current.price) / 1.56 + '%' }} />
        <input
          type="range"
          min="0"
          max={last}
          value={cursor ?? last}
          aria-label="Explore historical SOL prices"
          aria-valuetext={'$' + current.price.toFixed(2) + ' at ' + stamp}
          onChange={(e) => setCursor(Number(e.currentTarget.value))}
          onBlur={() => setCursor(undefined)}
        />
      </div>
      <div className="data-line axis">
        {[0, Math.round(last / 2), last].map((i) => (
          <span key={i}>{clock(points[i].time, range)}</span>
        ))}
      </div>
      <div className="data-line ranges">
        {(['1H', '1D', '7D'] as const).map((r) => (
          <button
            key={r}
            className="soft-btn"
            disabled={disabled || range === r}
            aria-pressed={range === r}
            onClick={() => load(r)}
          >
            {r}
            {r !== '1H' && r !== range ? ' · 1 credit' : ''}
          </button>
        ))}
      </div>
      <small>Coinbase · Market reference only. Swap triggers use Raydium Devnet.</small>
    </>
  )
}
