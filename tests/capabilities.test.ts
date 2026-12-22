import test from 'node:test'
import assert from 'node:assert/strict'
import { guides, topicFor } from '../lib/swap/capabilities'
import { interpret } from '../lib/swap/chat'

process.env.REFILL_DB = ':memory:'

test('questions from the chat retrieve product facts without generating an order or using model credit', async (t) => {
  const { advise } = await import('../lib/swap/advisor')
  const cases = [
    ['ok what you can do for me', 'capabilities'],
    ['and what kind of api are you using', 'integrations'],
    ['what you can fetch for me', 'data'],
    ['how i can coustomize you', 'customize'],
    ['like can i setup you with time swap or price tab and etc', 'strategies'],
    ['Can you schedule a swap?', 'strategies'],
    ['Do you use fixed prices?', 'pricing'],
    ['Swap when SOL is below $90', 'pricing'],
    ['Swap every hour', 'limits'],
  ] as const
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request')
  })
  for (const [question, expected] of cases) {
    assert.equal(topicFor(question), expected, question)
    assert.equal(interpret(question).kind, 'chat', question)
    assert.deepEqual(await advise(question), { kind: 'answer', ...guides[expected] })
  }
  assert.equal(network.mock.callCount(), 0)
  const plans = guides.strategies.suggestions.map((prompt) => interpret(prompt))
  assert.ok(plans.every((p) => p.kind === 'plan'))
  assert.deepEqual(plans[2], {
    kind: 'plan',
    plan: { delay: 2, condition: 'drop', percent: 3, deadline: 8 },
  })
})

test('SOL/USD uses a recent Coinbase trade and never supplies a Devnet swap instruction', async (t) => {
  const { advise } = await import('../lib/swap/advisor')
  const query = 'what is curretn price of sol'
  for (const q of [
    query,
    'What’s SOL worth now?',
    'How much is Solana?',
    'Refresh SOL price',
    'SOL/USD',
  ]) {
    assert.equal(topicFor(q), 'market', q)
    assert.equal(interpret(q).kind, 'chat')
  }
  for (const q of [
    'swap if SOL drops 5%',
    'what is my SOL wallet balance?',
    'price of SOL yesterday',
    'Swap 0.10 USDC for WSOL now',
    'What is the Devnet price of SOL?',
    'SOL price prediction',
  ]) {
    assert.notEqual(topicFor(q), 'market')
  }
  let time = new Date().toISOString()
  let price = '123.45'
  const call = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://api.exchange.coinbase.com/products/SOL-USD/ticker')
    return Response.json({ time, price })
  })
  const result = await advise(query)
  assert.ok(result.kind === 'answer')
  assert.match(result.text, /123.45.*Coinbase.*UTC.*Devnet/)
  assert.equal(call.mock.callCount(), 1)
  time = new Date(Date.now() - 180000).toISOString()
  const stale = await advise(query)
  assert.ok(
    stale.kind === 'answer' &&
      !stale.text.includes('123.45') &&
      stale.text.includes('couldn’t verify'),
  )
  time = new Date().toISOString()
  price = '0'
  assert.deepEqual(await advise(query), stale)
  call.mock.mockImplementation(async () => new Response('', { status: 503 }))
  assert.deepEqual(await advise(query), stale)
})
