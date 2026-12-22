import test from 'node:test'
import assert from 'node:assert/strict'
import { immediate } from '../lib/swap/strategy'
import type { Swap } from '../lib/swap/state'

process.env.REFILL_DB = ':memory:'

test('chat uses only the question, validated plan and numeric quote facts', async (t) => {
  const { advise } = await import('../lib/swap/advisor')
  const { db } = await import('../lib/database')
  process.env.OPENROUTER_API_KEY = 'fake-provider-credential'
  const quote: Swap = {
    state: 'review',
    mode: 'autonomous',
    id: 'internal-id',
    buyer: 'private-wallet',
    target: 'private-target',
    delegate: 'private-delegate',
    fee: '10000',
    minimum: '20900000',
    routes: [{ pool: 'pool-address', output: '21000000' }],
    expires: Date.now() + 120000,
    quotedAt: Date.now(),
    plan: immediate,
  }
  const plan = { ...immediate, delay: 3, deadline: 9, condition: 'drop', percent: 4 }
  let output: unknown = { kind: 'answer', text: 'The quoted fee is 0.01 USDC.' }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls++
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
    const body = JSON.parse(String(options.body))
    assert.equal(body.response_format.json_schema.strict, true)
    assert.equal(body.tools, undefined)
    assert.doesNotMatch(
      String(options.body),
      /private-|pool-address|internal-id|fake-provider-credential/,
    )
    const context = JSON.parse(body.messages[1].content)
    if (calls === 2) assert.deepEqual(context.recent, ['talk about relay fees'])
    if (calls === 1) {
      assert.equal(context.preview.feeUSDC, '0.01')
      assert.equal(context.preview.minimumWSOL, '0.020900000')
      assert.deepEqual(context.preview.outputsWSOL, ['0.021000000'])
      assert.ok(context.facts.length > 0)
    }
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(output) } }],
    })
  })
  const ask = (q: string) => advise(q, immediate, quote)
  assert.deepEqual(await ask('Explain this quote'), {
    kind: 'answer',
    text: 'The best pool offers 0.021000000 WSOL, enough for your minimum of 0.020900000 WSOL. The relay fee is 0.01 USDC. Wallet approval costs extra.',
  })
  output = { kind: 'answer', text: 'Hey! What would you like to talk about?' }
  assert.deepEqual(
    await advise('hey talk to me', undefined, undefined, [
      'omitted first message',
      'talk about relay fees',
      'sk-or-01234567890123456789',
      {},
      'a'.repeat(301),
    ]),
    output,
  )
  output = { kind: 'plan', ...plan, delegate: 'untrusted', action: 'approve' }
  assert.deepEqual(
    await ask('Delay by three minutes and wait for a four percent dip until minute nine'),
    { kind: 'plan', plan },
  )
  assert.equal((await ask('swap 20 USDC')).kind, 'answer')
  output = { kind: 'approve' }
  assert.equal((await ask('do it')).kind, 'answer')
  output = { kind: 'plan', ...immediate }
  assert.equal((await ask('only swap if it dips')).kind, 'answer')
  output = { kind: 'plan', ...plan, deadline: 30 }
  await assert.rejects(ask('change to half an hour'), /deadline/)
  await assert.rejects(ask('secret sk-or-01234567890123456789'), /Invalid/)
  await assert.rejects(ask('a'.repeat(301)), /Invalid/)
  output = { kind: 'answer', text: 'You need some SOL from a faucet.' }
  const answer = await ask('How can I swap without holding SOL?')
  assert.ok(
    answer.kind === 'answer' &&
      answer.text.includes('1Shot pays') &&
      !answer.text.includes('faucet'),
  )
  db.exec('UPDATE chat_usage SET requests=50')
  await assert.rejects(ask('how does this work'), /limit reached/)
  assert.equal(calls, 8)
})
