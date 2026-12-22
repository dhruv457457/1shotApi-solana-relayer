import { isAddress } from '@solana/kit'
import { balances } from '@/lib/solana/devnet'

export async function GET(request: Request) {
  const owner = new URL(request.url).searchParams.get('address')
  if (!owner || !isAddress(owner))
    return Response.json({ error: 'Invalid Solana address.' }, { status: 400 })
  try {
    return Response.json(await balances(owner), {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch {
    return Response.json({ error: 'Could not read Devnet balances.' }, { status: 502 })
  }
}
