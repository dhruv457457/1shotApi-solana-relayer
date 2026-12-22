import { ExternalLink } from 'lucide-react'
import type { ActivityProps } from '@/types/type'

export function Activity({ data }: ActivityProps) {
  return (
    <>
      {data && <p>{data.balance} credits available</p>}
      {!data?.entries.length && <p>Your API calls and payments will appear here.</p>}
      {data?.entries.map((entry, index) => (
        <div className="entry" key={entry.time + '-' + index}>
          <div>
            {entry.label}
            <small>{new Date(entry.time).toLocaleString()}</small>
          </div>
          {entry.delta !== 0 && (
            <b>
              {entry.delta > 0 ? '+' : ''}
              {entry.delta}
            </b>
          )}
          {entry.signature && (
            <a
              aria-label="View transaction"
              target="_blank"
              rel="noreferrer"
              href={'https://explorer.solana.com/tx/' + entry.signature + '?cluster=devnet'}
            >
              <ExternalLink size={17} />
            </a>
          )}
        </div>
      ))}
    </>
  )
}
