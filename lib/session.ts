import { cookies } from 'next/headers'
import { openSession, user } from './database'

export async function session() {
  const jar = await cookies()
  const previous = jar.get('refill')?.value
  if (previous && user(previous)) return previous

  const id = openSession()
  jar.set('refill', id, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 2592000 })
  return id
}
