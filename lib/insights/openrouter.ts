import { db } from '../database'

// One global limit per database, even if a visitor clears their cookies.
db.exec('CREATE TABLE IF NOT EXISTS chat_usage (day TEXT PRIMARY KEY, requests INTEGER NOT NULL)')

async function request(instructions: string, input: object, options: object) {
  const key = process.env.OPENROUTER_API_KEY
  if (!key) throw new Error('Chat model unavailable.')
  const usage = db
    .prepare(
      "INSERT INTO chat_usage VALUES (date('now'),1) ON CONFLICT(day) DO UPDATE SET requests=requests+1 WHERE requests<50",
    )
    .run()
  if (!usage.changes) throw new Error('Chat limit reached.')

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(16000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || 'openai/gpt-4.1-nano',
      provider: { require_parameters: true, data_collection: 'deny' },
      temperature: 0,
      max_tokens: 160,
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: JSON.stringify(input) },
      ],
      ...options,
    }),
  })
  if (!response.ok) throw new Error('Model unavailable.')
  const result = await response.json()
  return result.choices?.[0]
}

export async function selectTools(question: string, tools: object[]) {
  const choice = await request(
    'Choose read-only tools for the requested Solana data. Use one call per requested tool. SOL price defaults to 1H, wallet activity to 7 days. Use balances for current amounts, report for history. Do not invent other parameters.',
    { question },
    { tools, tool_choice: 'required' },
  )
  if (choice?.finish_reason !== 'tool_calls' || !Array.isArray(choice.message?.tool_calls))
    throw new Error('No tools selected.')
  return choice.message.tool_calls.map(
    (call: { function: { name: string; arguments: string } }) => ({
      ...JSON.parse(call.function.arguments),
      name: call.function.name,
    }),
  )
}

export async function complete(instructions: string, input: object, schema: object) {
  const choice = await request(instructions, input, {
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'refill_chat', strict: true, schema },
    },
  })
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string')
    throw new Error('Incomplete model response.')
  return JSON.parse(choice.message.content)
}
