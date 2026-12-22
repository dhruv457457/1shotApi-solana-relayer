import type { Call, ToolEvent } from './tools'

export type Lookup = { question: string } | { call: Call; id: string }

export async function* lookup(owner: string, request: Lookup) {
  const response = await fetch('/api/tools', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...request, owner }),
  })
  if (!response.ok || !response.body)
    throw new Error('Unable to start this lookup. Omit addresses and secrets.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) throw new Error('Connection interrupted. Check the credit history before retrying.')
      const lines = (buffer + value).split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        const event: ToolEvent = JSON.parse(line)
        if (event.type === 'done') return
        yield event
      }
    }
  } finally {
    reader.releaseLock()
  }
}
