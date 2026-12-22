import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize } from '../lib/insights/activity'
import { validateCall, costOf, type ToolEvent } from '../lib/insights/tools'
import { interpret } from '../lib/swap/chat'
import { immediate } from '../lib/swap/strategy'

process.env.REFILL_DB = ':memory:'
process.env.OPENROUTER_API_KEY = 'mock-only'
process.env.OPENROUTER_MODEL = 'openai/gpt-4.1-nano'

test('common prompts stay local and compound requests use only read tools', async (t) => {
  const { planReads } = await import('../lib/insights/execute')
  const steps: string[] = []
  const step = (msg: string) => steps.push(msg)
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body))
    assert.equal(body.max_tokens, 160)
    assert.equal(body.tools.length, 3)
    assert.equal(body.model, 'openai/gpt-4.1-nano')
    assert.equal(body.tool_choice, 'required')
    return Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              { function: { name: 'wallet_balances', arguments: '{}' } },
              { function: { name: 'sol_chart', arguments: '{"range":"1H"}' } },
            ],
          },
        },
      ],
    })
  })
  assert.deepEqual(await planReads('Show my 7-day wallet report', step), [
    { name: 'wallet_report', days: 7 },
  ])
  assert.deepEqual(await planReads('What is the current price of SOL?', step), [
    { name: 'sol_chart', range: '1H' },
  ])
  assert.equal(fetchMock.mock.callCount(), 0)
  const calls = await planReads('Show my balances and SOL price', step)
  assert.deepEqual(
    calls.map((c) => c.name),
    ['wallet_balances', 'sol_chart'],
  )
  assert.equal(fetchMock.mock.callCount(), 1)
  assert.throws(() => validateCall({ name: 'trade' }))
  assert.throws(() => validateCall({ name: 'wallet_report', days: 900 }))
  assert.equal(costOf(validateCall({ name: 'wallet_report', days: 7, cost: 0 })), 2)
})

test('metered calls require a click, charge once after success and do not charge on error', async (t) => {
  const { executeRead } = await import('../lib/insights/execute')
  const { openSession, dashboard } = await import('../lib/database')
  const owner = '11111111111111111111111111111111'
  const events: ToolEvent[] = []
  const id = openSession()
  const run = (request?: string) =>
    executeRead(
      id,
      owner,
      { name: 'wallet_report', days: 7 },
      request,
      (event) => events.push(event),
      new AbortController().signal,
    )
  let fail = true
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    fail ? new Response(null, { status: 500 }) : Response.json({ result: [] }),
  )
  await run()
  assert.equal(events[0].type, 'offer')
  assert.equal(mock.mock.callCount(), 0)
  await assert.rejects(run('id'), /No new charge/)
  assert.equal(dashboard(id).balance, 4)
  fail = false
  await run('id')
  assert.equal(events.at(-1)?.type, 'result')
  assert.equal(dashboard(id).balance, 2)
  await assert.rejects(run('id'), /Already processed/)
  assert.equal(dashboard(id).balance, 2)
  assert.equal(dashboard(id).entries.length, 1)
})

test('wallet activity counts a signature once and scopes USDC totals to the UTC window', () => {
  const now = Date.parse('2026-12-19T12:00:00Z')
  const entry = { signature: 'same', blockTime: now / 1000, err: null }
  const report = summarize(
    'owner',
    7,
    now,
    [
      entry,
      { ...entry, signature: 'failed', err: 'err' },
      { ...entry, signature: 'old', blockTime: now / 1000 - 7 * 86400 },
    ],
    [entry],
    [
      {
        signature: 'same',
        time: entry.blockTime,
        change: '-1.01',
        fee: '0.01',
        sent: '1',
        kind: 'Sent',
      },
    ],
  )
  assert.equal(report.rows.length, 2)
  assert.equal(report.dates.length, 7)
  assert.equal(report.rows.filter((r) => r.failed).length, 1)
  assert.equal(report.net, '-1.01')
  assert.equal(report.fees, '0.01')
  assert.equal(report.missing, 0)
})

test('recurring plans are bounded and retain fee and price limits', () => {
  assert.deepEqual(
    interpret('Swap every 2 minutes 3 times if SOL drops 4% with max fee 0.015 USDC'),
    {
      kind: 'plan',
      plan: { ...immediate, condition: 'drop', percent: 4, cycles: 3, interval: 2, maxFee: 15000 },
    },
  )
  for (const q of [
    'Swap every 5 minutes 3 times',
    'Swap every 1 minute 6 times',
    'Swap now with max fee 0.021 USDC',
    'Swap every 2 minutes 3 times unless the price rises',
  ])
    assert.equal(interpret(q).kind, 'error')
})
