import { Download } from 'lucide-react'
import type { ActivityReport, Days } from '@/lib/insights/tools'

function download(report: ActivityReport) {
  const csv = [
    'UTC,Signature,Status,Action,USDC change,Verified relay fee (USDC)',
    ...report.rows.map((r) =>
      [
        new Date(r.time).toISOString(),
        r.signature,
        r.failed ? 'Failed' : 'Confirmed',
        r.detail?.kind,
        r.detail?.change,
        r.detail?.fee,
      ].join(','),
    ),
  ].join('\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  link.download = 'devnet-' + report.days + 'd.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function Activity({
  report,
  disabled,
  load,
}: {
  report: ActivityReport
  disabled: boolean
  load: (days: Days) => void
}) {
  const { days, owner, rows, dates, net, fees, partial, missing } = report
  const counts = dates.map(
    (date) => rows.filter((r) => new Date(r.time).toISOString().startsWith(date)).length,
  )
  const peak = Math.max(...counts, 1)
  const failed = rows.filter((r) => r.failed).length
  return (
    <>
      <div className="data-line">
        <strong>{days}-day activity</strong>
        <small title={owner}>
          {owner.slice(0, 4)}…{owner.slice(-4)} · Devnet
        </small>
        <button className="soft-btn" disabled={!rows.length} onClick={() => download(report)}>
          <Download size={14} /> CSV
        </button>
      </div>
      <div className="metrics">
        <div>
          <strong>{rows.length}</strong>
          <small>
            {rows.length - failed} succeeded · {failed} failed
          </small>
        </div>
        <div>
          <strong>
            {Number(net) > 0 ? '+' : ''}
            {net}
          </strong>
          <small>Net USDC</small>
        </div>
        <div>
          <strong>{fees}</strong>
          <small>Verified fees · USDC</small>
        </div>
      </div>
      <div className="histogram" aria-label="Daily transaction count">
        {dates.map((date, i) => (
          <div
            key={date}
            title={date + ' · ' + counts[i] + ' transactions'}
            aria-label={date + ' · ' + counts[i] + ' transactions'}
          >
            {days !== 30 && <small>{counts[i]}</small>}
            <i style={{ height: Math.max(2, (counts[i] * 70) / peak) }} />
            <small>{days === 30 ? (i % 5 === 0 ? date.slice(-2) : '') : date.slice(-2)}</small>
          </div>
        ))}
      </div>
      <small>
        {dates[0]} – {dates.at(-1)} · UTC through{' '}
        {new Date(report.checkedAt).toISOString().slice(11, 16)} · Wallet + USDC account
      </small>
      {(partial || missing > 0) && (
        <p className="loss">
          Partial totals · no credits charged.{' '}
          {partial ? 'Up to 500 signatures per address. Some dates may be missing. ' : ''}
          {missing > 0 && missing + ' USDC receipts unavailable or beyond the 24-receipt limit.'}
        </p>
      )}
      {!rows.length ? (
        <p>No transactions found for these dates.</p>
      ) : (
        <details>
          <summary>View transactions</summary>
          <div className="activity-scroll">
            {rows.map((r) => (
              <a
                key={r.signature}
                className="data-line"
                target="_blank"
                rel="noreferrer"
                href={'https://explorer.solana.com/tx/' + r.signature + '?cluster=devnet'}
              >
                <small>{new Date(r.time).toISOString().slice(5, 16).replace('T', ' ')}</small>
                <span>{r.failed ? 'Failed' : (r.detail?.kind ?? 'Confirmed')}</span>
                <strong>{r.detail ? r.detail.change + ' USDC' : 'Explorer'} ↗</strong>
              </a>
            ))}
          </div>
        </details>
      )}
      <div className="data-line ranges">
        {([7, 10, 30] as const).map((d) => (
          <button
            className="soft-btn"
            key={d}
            disabled={disabled || days === d}
            aria-pressed={days === d}
            onClick={() => load(d)}
          >
            {d}D{days !== d ? ' · 2 credits' : ''}
          </button>
        ))}
      </div>
    </>
  )
}
