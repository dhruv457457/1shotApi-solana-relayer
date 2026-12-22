import type { Metadata } from 'next'
import '@fontsource-variable/literata/standard.css'
import '@fontsource-variable/literata/standard-italic.css'
import '@fontsource-variable/dm-sans'
import './globals.css'

export const metadata: Metadata = {
  title: 'Refill · Solana swap agent',
  description: 'Compare Raydium Devnet pools and authorize a single USDC swap with 1Shot.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
