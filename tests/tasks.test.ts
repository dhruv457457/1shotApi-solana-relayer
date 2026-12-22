import assert from 'node:assert/strict'
import test from 'node:test'
import {
  organize,
  answerDraft,
  exampleReply,
  canSuggestRead,
  checklistExample,
} from '../lib/agent/tasks'
import { combinedExample } from '../lib/swap/chat'
import { immediate } from '../lib/swap/strategy'

const checklist =
  '- Approve a shared 5 USDC budget through the embedded wallet.\n- [ ] Execute three recurring swaps without additional signatures.\n- [ ] Execute a conditional swap when its price condition is satisfied.\n- [ ] Request wallet analytics while a swap is running.\n- [ ] Consume credits and trigger automatic refill.'
test('markdown and plain English produce separate budget, swap, report and refill tasks', () => {
  for (const text of [checklist, checklistExample]) {
    const result = organize(text)!
    assert.deepEqual(
      result.map((item) => item.kind),
      ['budget', 'swap', 'swap', 'read', 'refill'],
    )
    assert.equal(result.some(canSuggestRead), false)
    const [, recurring, conditional, read] = result
    assert.equal(recurring.kind, 'swap')
    assert.equal(conditional.kind, 'swap')
    assert.equal(recurring.draft.cycles, 3)
    assert.equal(recurring.draft.amount, undefined)
    assert.equal(recurring.draft.strategy, undefined)
    assert.equal(conditional.draft.strategy, undefined)
    assert.equal(conditional.draft.kind, 'conditional')
    assert.deepEqual(read, { kind: 'read', call: { name: 'wallet_report', days: 7 } })
  }
  assert.deepEqual(organize(checklist)?.[0], { kind: 'budget', requested: 5 })
})
test('replying in pieces preserves the count and validates the original schedule', () => {
  const item = organize('Run three recurring swaps')![0]
  assert.equal(item.kind, 'swap')
  const draft = answerDraft(item.draft, '0.125 USDC each')!
  assert.equal(draft.strategy, undefined)
  assert.equal(exampleReply(draft), 'every 2 minutes')
  assert.deepEqual(answerDraft(draft, 'two minutes')?.strategy, {
    ...immediate,
    cycles: 3,
    interval: 2,
    amount: 125000,
  })
  assert.throws(() => answerDraft(draft, 'every 5 minutes'), /10 minutes/)
  assert.equal(answerDraft(draft, 'yes'), undefined)
  assert.equal(answerDraft(draft, 'every 1 minute only if ETH goes up'), undefined)
  const partial = organize('Swap 0.18 USDC every two minutes')![0]
  assert.equal(partial.kind, 'swap')
  assert.deepEqual(answerDraft(partial.draft, 'four times')?.strategy, {
    ...immediate,
    cycles: 4,
    interval: 2,
    amount: 180000,
  })
})
test('a conditional draft never falls back to a market order', () => {
  const item = organize('Execute a conditional swap')![0]
  assert.equal(item.kind, 'swap')
  const draft = answerDraft(item.draft, 'if SOL drops 4% within 9 minutes')!
  assert.equal(draft.strategy, undefined)
  assert.deepEqual(answerDraft(draft, '0.5 USDC')?.strategy, {
    ...immediate,
    amount: 500000,
    percent: 4,
    deadline: 9,
    condition: 'drop',
  })
  assert.throws(() => answerDraft(draft, '0.0000001 USDC'))
  assert.throws(() => answerDraft(draft, '21%'))
  for (const reply of [
    'approve 5 USDC',
    '-1 USDC',
    '0.5 USDC if BTC drops',
    '0.1 USDC unless fees rise',
    '5 USDC budget',
    '0.2 USDC 0.3 USDC',
  ])
    assert.equal(answerDraft(draft, reply), undefined)
})
test('task planning keeps individual swaps, comments and readings separate', () => {
  assert.equal(organize('Swap 0.10 USDC for WSOL now'), undefined)
  assert.equal(organize('How do recurring swaps work?'), undefined)
  assert.equal(organize('Show my 7-day wallet report'), undefined)
  assert.deepEqual(
    organize(combinedExample)?.map((i) => i.kind),
    ['swap', 'read'],
  )
  const result = organize(
    '1. Check my budget.\n2. Swap 0.07 USDC if SOL drops 3%.\n3. Show my SOL price chart.',
  )!
  assert.deepEqual(
    result.map((i) => i.kind),
    ['budget', 'swap', 'read'],
  )
  for (const suffix of [
    'Only if SOL drops 3%.',
    'Do not transfer anything.',
    'Unless the fee exceeds 0.01 USDC.',
  ]) {
    const plan = organize('Swap 0.10 USDC now. ' + suffix)
    assert.ok(!plan?.some((i) => i.kind === 'swap'))
  }
  assert.equal(
    canSuggestRead({ kind: 'unknown', text: 'Please summarize my account inflows' }),
    true,
  )
  assert.equal(canSuggestRead({ kind: 'unknown', text: 'Send 1 USDC to a wallet' }), false)
})
