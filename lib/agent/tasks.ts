import { dataQueries, type Call } from '../insights/tools'
import { interpret, splitTasks } from '../swap/chat'
import { immediate, parseAmount, validateStrategy, type Strategy } from '../swap/strategy'

export const checklistExample =
  'Check my budget. Run three recurring swaps. Add a conditional swap. Show my weekly wallet activity and check auto-refill.'

export type Draft = {
  kind: 'repeat' | 'conditional' | 'single'
  amount?: number
  cycles?: number
  interval?: number
  drop?: number
  deadline?: number
  strategy?: Strategy
}

export type Item =
  | { kind: 'budget'; requested?: number }
  | { kind: 'refill' }
  | { kind: 'read'; call: Call; status?: 'running' | 'done' | 'partial' | 'error' }
  | { kind: 'swap'; draft: Draft; id?: string }
  | { kind: 'unknown'; text: string }

export const maxMessage = 1500
export function canSuggestRead(item: Item): item is Extract<Item, { kind: 'unknown' }> {
  return (
    item.kind === 'unknown' &&
    item.text.length <= 300 &&
    /\b(account|wallet|token|sol|solana|usdc|hold|funds|coins|inflows|outflows|market|price)\b/i.test(
      item.text,
    ) &&
    !/\b(swap|swaps|transfer|send|trade|buy|sell|if|unless|never|approve|execute|not|avoid|except|only|mainnet|don't)\b/i.test(
      item.text,
    )
  )
}
export type Checklist = { items: Item[]; since: number; owner?: string }
const numbers = 'zero one two three four five six seven eight nine ten'.split(' ')
const digits = (text: string) =>
  text
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (word) =>
      String(numbers.indexOf(word)),
    )

function swapItem(strategy: Strategy): Item {
  const kind = strategy.cycles ? 'repeat' : strategy.condition !== 'best' ? 'conditional' : 'single'
  return { kind: 'swap', draft: { kind, strategy } }
}

// Only complete, locally validated commands produce a strategy. A vague request is a draft.
function classify(line: string): Item[] {
  const q = digits(line)
    .replace(/^(?:please |can you |could you |i want to |i want |let's )/, '')
    .replace(/[.!?]+$/, '')
    .trim()
  const unknown: Item[] = [{ kind: 'unknown', text: line }]
  if (
    /\b(?:never|don't|dont|do not|unless|cancel|revoke|stop|instead|except|sell|mainnet|send|transfer|eth|btc|usdt)\b|\$/.test(
      q,
    )
  )
    return unknown
  if (
    /\b(?:auto[ -]?refill|automatic(?:ally)? (?:refill|top[ -]?up)|consume credits|refill my credits)\b/.test(
      q,
    )
  )
    return [{ kind: 'refill' }]
  if (
    /\b(?:budget|allowance|delegation|permissions?)\b/.test(q) &&
    !/\b(?:swap|swaps|trade|trades)\b/.test(q)
  ) {
    const requested = q.match(/(\d*\.?\d+)\s*usdc\b/)
    return [{ kind: 'budget', requested: requested ? Number(requested[1]) : undefined }]
  }
  const clean = q.replace(
    / (?:while|during) (?:a |the |my )?(?:swap|swaps|strategy)(?: is running| are running)?$/,
    '',
  )
  const reads = dataQueries(clean)
  if (reads.length && !/\b(?:swaps?|trades?|dca|buy|execute|order)\b/.test(clean))
    return reads.map((call) => ({ kind: 'read', call }))

  const cmd = q.replace(/^(?:run|execute|schedule|plan|start|set up|add) (?:a |an )?(?=swap\b)/, '')
  const intent = interpret(cmd)
  if (intent.kind === 'plan' && /\b(?:swap|dca|trade|buy|convert)\b/.test(cmd))
    return [swapItem(intent.plan)]
  const partial = q.match(
    /^(?:swap|trade|dca)(?: (\d*\.?\d+) usdc)?(?: (?:to|for) (?:sol|wsol))? (?:every (?:a |(\d+) )?(?:minutes?|mins?)|(\d+) times)$/,
  )
  if (partial) {
    try {
      return [
        {
          kind: 'swap',
          draft: finish({
            kind: 'repeat',
            amount: partial[1] ? parseAmount(partial[1]) : undefined,
            interval: partial[3] ? undefined : Number(partial[2] ?? 1),
            cycles: partial[3] ? Number(partial[3]) : undefined,
          }),
        },
      ]
    } catch {
      return unknown
    }
  }
  const repeat = q.match(
    /^(?:(?:run|execute|schedule|plan|start|set up|add|do|make) )?(?:a |an )?(?:(\d+) )?(?:(?:recurring|repeated|periodic|scheduled) )?(?:trades?|swaps?)(?: (?:of |for )?(\d*\.?\d+) usdc(?: each)?)?(?: every (\d+) (?:minutes?|mins?))?(?: without (?:additional |extra |more )?(?:signatures?|approvals?))?$/,
  )
  const conditional = q.match(
    /^(?:(?:run|execute|schedule|plan|start|set up|add|do|make) )?(?:a |an )?(?:conditional|price[ -]based) swap(?: (?:of |for )?(\d*\.?\d+) usdc)?(?: when (?:its |the )?(?:price )?(?:condition|target) is (?:satisfied|met))?$/,
  )
  if (
    (repeat && (repeat[1] || repeat[3] || /recurring|repeated|periodic|scheduled/.test(q))) ||
    conditional
  ) {
    const size = repeat?.[2] ?? conditional?.[1]
    try {
      const draft: Draft = {
        kind: repeat ? 'repeat' : 'conditional',
        cycles: repeat?.[1] ? Number(repeat[1]) : undefined,
        interval: repeat?.[3] ? Number(repeat[3]) : undefined,
        amount: size ? parseAmount(size) : undefined,
      }
      return [{ kind: 'swap', draft: finish(draft) }]
    } catch {
      return unknown
    }
  }
  return unknown
}

function finish(draft: Draft): Draft {
  const { amount, cycles, interval, drop, deadline, kind } = draft
  if (cycles !== undefined && (cycles < 2 || cycles > 5)) throw Error('Choose 2–5 swaps.')
  if (interval !== undefined && (interval < 1 || interval >= 10))
    throw Error('Choose a whole interval from 1 to 9 minutes.')
  if (cycles && interval && (cycles - 1) * interval >= 10)
    throw Error('The last swap must start within 10 minutes. Try a shorter interval.')
  if (drop !== undefined && (drop < 1 || drop > 20)) throw Error('Use a whole drop from 1% to 20%.')
  if (deadline !== undefined && (deadline < 1 || deadline > 10))
    throw Error('Choose a deadline from 1 to 10 minutes.')
  if (!amount || (kind === 'repeat' && (!cycles || !interval)) || (kind === 'conditional' && !drop))
    return draft
  return {
    ...draft,
    strategy: validateStrategy({
      ...immediate,
      amount,
      cycles,
      interval,
      deadline: deadline ?? immediate.deadline,
      condition: drop ? 'drop' : 'best',
      percent: drop ?? 0,
    }),
  }
}

export function clarification(d: Draft) {
  if (d.strategy) return ''
  const missing = []
  if (!d.amount) missing.push('USDC per swap')
  if (d.kind === 'repeat' && !d.cycles) missing.push('how many swaps (2–5)')
  if (d.kind === 'repeat' && !d.interval) missing.push('minutes between swaps')
  if (d.kind === 'conditional' && !d.drop) missing.push('the SOL drop percentage (1–20%)')
  if (!d.amount && missing.length === 1) return 'How much USDC should each swap use?'
  if (d.kind === 'conditional' && !d.amount && !d.drop)
    return 'How much USDC, and what SOL price drop should trigger it?'
  if (d.kind === 'repeat' && d.cycles && !d.amount && !d.interval)
    return 'How much USDC per swap, and how many minutes apart?'
  if (d.kind === 'repeat' && d.cycles && d.amount && !d.interval)
    return 'How many minutes between swaps?'
  return 'Please specify ' + missing.join(' and ') + '.'
}

export function exampleReply(d: Draft) {
  const fields = []
  if (!d.amount) fields.push('0.10 USDC')
  if (d.kind === 'repeat' && !d.interval) fields.push('every 2 minutes')
  if (d.kind === 'repeat' && !d.cycles) fields.push('3 times')
  if (d.kind === 'conditional' && !d.drop) fields.push('if SOL drops 3%')
  return fields.join(' ')
}

// Accept only explicit values. Do not discard extra conditions, or reinterpret a budget as a swap amount.
export function answerDraft(d: Draft, text: string) {
  const next = { ...d }
  let rest = digits(text.trim())
    .replace(/[.!?]$/, '')
    .replace(/^(?:use|make it|swap) /, '')
    .replace(/\bevery (?:a )?minute\b/, 'every 1 minute')
    .replace(/\bpercent\b/g, '%')
  function take(pattern: RegExp, assign: (value: string) => void) {
    rest = rest.replace(pattern, (_, value: string) => {
      assign(value)
      return ' '
    })
  }
  take(
    /(?:^|\s)(\d*\.?\d+)\s*usdc\b(?: (?:each|per swap))?/,
    (value) => (next.amount = parseAmount(value)),
  )
  if (d.kind === 'repeat') {
    if (!d.interval) rest = rest.replace(/^(\d+) (minutes?|mins?)$/, 'every $1 minutes')
    take(/\bevery (\d+)\s*(?:m|mins?|minutes?)\b/, (value) => (next.interval = Number(value)))
    take(/(?:^|\s)(\d+) (?:times|swaps)\b/, (value) => (next.cycles = Number(value)))
  } else if (d.kind === 'conditional') {
    take(
      /(?:^|\s)(?:(?:if |when )?(?:sol |it )?(?:drops? |falls? |dips? )(?:by )?)?(\d+)\s*%(?: (?:drop|dip))?/,
      (value) => (next.drop = Number(value)),
    )
    take(/\bwithin (\d+) (?:mins?|minutes?)\b/, (value) => (next.deadline = Number(value)))
  }
  if (rest.replace(/\band\b/g, '').replace(/[,\s]/g, '') || !/\d/.test(digits(text))) return
  return finish(next)
}

export function organize(text: string): Item[] | undefined {
  const combined = splitTasks(text)
  if (combined)
    return [
      swapItem(combined.plan),
      ...dataQueries(combined.question).map((call) => ({ kind: 'read' as const, call })),
    ]
  const lines = text
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ xX]?\]\s*)?/gm, '')
    .split(
      /\n+|;\s*|[.!?]\s+|(?:,\s*(?:and )?|\s+(?:and (?:also )?|also |meanwhile,? |while you |and then ))(?=(?:show|check|fetch|get|run|execute|request|add|swap|plan|track|schedule|review|monitor|tell|give|enable)\b)/i,
    )
    .map((part) => part.trim().replace(/^(?:meanwhile,? |then |also )/i, ''))
    .filter(Boolean)
  const multi = lines.length > 1
  // Keep fully specified single swaps on the direct quote path.
  if (!multi && interpret(text).kind === 'plan') return
  const items = lines.flatMap(classify)
  if (
    !multi &&
    !items.some((item) => item.kind === 'swap' || item.kind === 'budget' || item.kind === 'refill')
  )
    return
  if (!multi && /^(?:what|how|does|do i|why|can i|is|when|which)\b/i.test(text.trim())) return
  if (
    !items.length ||
    (items.every((item) => item.kind === 'unknown') && (!multi || !items.some(canSuggestRead)))
  )
    return
  if (
    items.some((item) => item.kind === 'swap') &&
    items.some(
      (item) =>
        item.kind === 'unknown' &&
        /\b(only|if|when|unless|before|after|until|below|above|stop|cancel|avoid|limit|fee|cap|never|don't|except|send|transfer)\b|[%$]/i.test(
          item.text,
        ),
    )
  )
    return [
      {
        kind: 'unknown',
        text: 'I couldn’t safely match every condition to a swap. Send each swap with its own conditions.',
      },
    ]
  return items
}
