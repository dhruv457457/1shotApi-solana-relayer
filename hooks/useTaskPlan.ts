import { useState } from 'react'
import {
  answerDraft,
  canSuggestRead,
  clarification,
  exampleReply,
  type Item,
  type Checklist,
} from '@/lib/agent/tasks'
import { validateCall } from '@/lib/insights/tools'
import type { Strategy } from '@/lib/swap/strategy'
import type { Run } from '@/types/type'

type SwapItem = Extract<Item, { kind: 'swap' }>
type ReadItem = Extract<Item, { kind: 'read' }>

export function useTaskPlan(
  say: (message: string) => void,
  propose: (strategy: Strategy) => void,
  run: Run,
) {
  const [list, setList] = useState<Checklist>()
  const [selected, select] = useState<number>()
  const [visible, show] = useState(true)
  const item = selected === undefined ? undefined : list?.items[selected]
  const draft = item?.kind === 'swap' && !item.draft.strategy ? item.draft : undefined
  function clear() {
    setList(undefined)
    select(undefined)
    show(true)
  }
  function update(index: number, next: Item) {
    setList(
      (prev) =>
        prev && { ...prev, items: prev.items.map((item, i) => (i === index ? next : item)) },
    )
  }
  function track(index: number, status: ReadItem['status']) {
    const read = list?.items[index]
    if (read?.kind === 'read') update(index, { ...read, status })
  }
  function bind(id: string, plan: Strategy) {
    if (item?.kind === 'swap' && selected !== undefined) {
      update(selected, { ...item, id, draft: { ...item.draft, strategy: plan } })
    }
  }
  function release() {
    if (item?.kind === 'swap' && selected !== undefined)
      update(selected, { ...item, id: undefined })
    select(undefined)
  }
  function choose(index: number, swap: SwapItem) {
    select(index)
    if (swap.draft.strategy) {
      show(false)
      propose(swap.draft.strategy)
    } else {
      show(true)
      say(clarification(swap.draft) + ' For example, “' + exampleReply(swap.draft) + '”.')
    }
  }
  function answer(text: string) {
    if (!draft || selected === undefined) return false
    try {
      const next = answerDraft(draft, text)
      if (!next) return false
      const swap: SwapItem = { kind: 'swap', draft: next }
      update(selected, swap)
      choose(selected, swap)
    } catch (e) {
      say(e instanceof Error ? e.message : 'Check your swap settings.')
    }
    return true
  }

  async function begin(items: Item[], owner: string, since: number, ai: boolean) {
    select(undefined)
    show(true)
    // One optional model request per checklist. Wallet, budget and trading clauses stay local.
    const unknowns = items.filter(canSuggestRead)
    if (ai && unknowns.length) {
      await run('Matching read tools…', async () => {
        try {
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ selectReads: true, question: unknowns[0].text }),
          })
          if (!response.ok) return
          const { calls } = await response.json()
          const suggestions: Item[] = calls
            .map(validateCall)
            .map((call: ReadItem['call']) => ({ kind: 'read', call }))
          if (suggestions.length)
            items = items.flatMap((item) => (item === unknowns[0] ? suggestions : [item]))
        } catch {
          /* Keep the unresolved item so the user can clarify. */
        }
      })
    }
    setList({ items, since, owner: owner || undefined })
    const i = items.findIndex((entry) => entry.kind === 'swap' && !entry.draft.strategy)
    const first = items[i]
    if (first?.kind === 'swap') choose(i, first)
  }
  return {
    list,
    selected,
    draft,
    visible,
    show,
    clear,
    choose,
    answer,
    bind,
    release,
    track,
    begin,
    unselect: () => select(undefined),
  }
}
