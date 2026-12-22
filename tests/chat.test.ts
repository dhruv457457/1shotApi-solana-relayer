import test from 'node:test'
import assert from 'node:assert/strict'
import { interpret, examples } from '../lib/swap/chat'
import { immediate, minimumOutput, validateStrategy } from '../lib/swap/strategy'

test('all suggested prompts and the composer placeholder have working intents', () => {
  assert.deepEqual(
    examples.map((text) => interpret(text).kind),
    ['plan', 'plan', 'plan', 'plan', 'plan', 'quote', 'research', 'research'],
  )
  assert.deepEqual(interpret('Swap 0.10 USDC for WSOL in 2 minutes'), {
    kind: 'plan',
    plan: { ...immediate, delay: 2 },
  })
  assert.equal(interpret('What can I ask?').kind, 'help')
  for (const text of ['Hey talk to me', 'hi', 'Hello there!', 'Can we chat?'])
    assert.equal(interpret(text).kind, 'greeting', text)
  assert.equal(interpret('Why does my wallet need approval?').kind, 'chat')
  for (const reply of [
    'okay give me',
    'show live quotes',
    'yes, show me the pools',
    'refresh quote',
  ]) {
    assert.equal(interpret(reply).kind, 'quote')
  }
  assert.equal(interpret('Yes!').kind, 'yes')
  assert.equal(interpret('Approve once').kind, 'approve')
  assert.equal(interpret('cancel').kind, 'cancel')
})

test('introductions and name follow-ups go to chat, not the swap planner', () => {
  for (const message of ['my name is dhruv', 'what is my name?', 'do you remember me?']) {
    assert.equal(interpret(message).kind, 'chat')
    assert.equal(interpret(message, immediate).kind, 'chat')
  }
  assert.equal(interpret('swap in 11 minutes').kind, 'error')
})

test('time and price conditions compose and can be revised in chat', () => {
  const expected = { delay: 2, deadline: 8, condition: 'drop' as const, percent: 3 }
  assert.deepEqual(interpret('Swap in 2 minutes only if SOL drops 3% within 8 minutes'), {
    kind: 'plan',
    plan: expected,
  })
  assert.deepEqual(interpret('Make it three minutes', expected), {
    kind: 'plan',
    plan: { ...expected, delay: 3 },
  })
  assert.deepEqual(interpret('Wait for 5% more WSOL', expected), {
    kind: 'plan',
    plan: { ...expected, condition: 'more', percent: 5 },
  })
  assert.deepEqual(interpret('Swap now', expected), { kind: 'plan', plan: immediate })
  assert.deepEqual(interpret('Wait two minutes and only swap if SOL drops 5%'), {
    kind: 'plan',
    plan: { ...immediate, delay: 2, percent: 5, condition: 'drop' },
  })
})

test('unsupported amounts, directions, expiry and ambiguous approvals fail closed', () => {
  for (const text of [
    'swap 1.0000001 USDC now',
    'sell WSOL for USDC',
    'swap USDC to BTC',
    'never swap',
    'swap tomorrow',
    'swap in 5 minutes within 3 minutes',
    'wait for 22% more WSOL',
    'swap after 2 hours',
    'swap every minute',
    'swap unless SOL drops 4%',
    'yes if ETH drops',
    'swap 0.10 USDC only if SOL goes up',
    'swap to SOL then send it to my wallet',
  ]) {
    assert.ok(['error', 'chat'].includes(interpret(text).kind), text)
  }
  for (const patch of [
    { delay: -1 },
    { deadline: 11 },
    { deadline: 1.5 },
    { condition: 'bad' },
    { condition: 'drop', percent: 0 },
    { condition: 'more', percent: 21 },
    { delay: 10 },
    { percent: 3 },
  ])
    assert.throws(() => validateStrategy({ ...immediate, ...patch } as typeof immediate))
})

test('price drop and extra output have distinct floors rounded up', () => {
  assert.equal(minimumOutput(10000n, immediate), 9900n)
  assert.equal(minimumOutput(10000n, { ...immediate, condition: 'more', percent: 5 }), 10500n)
  assert.equal(minimumOutput(10000n, { ...immediate, condition: 'drop', percent: 5 }), 10527n)
})
