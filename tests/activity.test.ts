import assert from 'node:assert/strict'
import test from 'node:test'
import { combinedExample, splitTasks } from '../lib/swap/chat'
import { dataQueries } from '../lib/insights/tools'
import { immediate } from '../lib/swap/strategy'

process.env.REFILL_DB = ':memory:'

test('the recurring swap and weekly activity request produce two independent tasks', () => {
  const tasks = splitTasks(combinedExample)
  assert.deepEqual(tasks?.plan, { ...immediate, cycles: 3, interval: 2 })
  assert.deepEqual(dataQueries(tasks!.question), [{ name: 'wallet_report', days: 7 }])
  assert.equal(
    splitTasks('Swap every 2 minutes 3 times and show me the SOL price')?.plan.interval,
    2,
  )
  for (const prompt of [
    combinedExample.replace('0.10', '0.0000001'),
    combinedExample.replace('two', 'ten'),
    combinedExample + ' Only if SOL falls by 5%.',
    combinedExample + ' Then transfer 2 USDC.',
    'Swap now and show my balance before trading.',
  ])
    assert.equal(splitTasks(prompt), undefined, prompt)
})

test('receipt totals are session-specific, atomic and independent of the visible history limit', async () => {
  const { openSession, atomic, recordExecution, agentActivity } = await import('../lib/database')
  const session = openSession()
  const event = { label: 'Swap 1 of 1', amount: 100_000, fee: 10_000, signature: 'abc' }
  atomic(() => recordExecution(session, event))
  assert.throws(
    () =>
      atomic(() => {
        recordExecution(session, { ...event, signature: 'rolled-back' })
        recordExecution(session, event)
      }),
    /unique/i,
  )
  assert.equal(agentActivity(session).spent, 110000)
  assert.equal(agentActivity(openSession()).receipts.length, 0)
  for (let i = 1; i <= 50; i++)
    atomic(() => recordExecution(session, { ...event, signature: String(i) }))
  const history = agentActivity(session)
  assert.equal(history.receipts.length, 50)
  assert.equal(history.receipts[0].signature, '50')
  assert.equal(history.spent, 51 * 110000)
  assert.equal(history.fees, 51 * 10000)
})
