import { dataQueries } from '../insights/tools'
import { topicFor } from './capabilities'
import { immediate, parseAmount, validateStrategy, type Strategy } from './strategy'

export const combinedExample =
  'Swap 0.10 USDC every two minutes, three times. Meanwhile, show my weekly wallet activity.'

// Only split off a read-only query. A second trade or an extra condition must never
// be silently removed from the user's order.
export function splitTasks(input: string) {
  const parts = input
    .trim()
    .split(/(?:[.;,]\s*|\s+)(?:meanwhile,?\s+|and (?:also )?(?=show|check|fetch|get))/i)
  if (parts.length !== 2) return
  const [command, question] = parts
  if (
    !/^(?:swap|dca|buy|trade)\b/i.test(command) ||
    !dataQueries(question).length ||
    /\b(unless|after|before|when|until|except|only|limit|cap|order|transfer|send|approve|revoke)\b|[%$]/i.test(
      question,
    )
  )
    return
  const intent = interpret(command)
  if (intent.kind === 'plan') return { plan: intent.plan, question }
}

export const starters = [
  'Swap 0.10 USDC for WSOL now',
  'Swap in 2 minutes',
  'Swap if SOL drops 5% within 10 minutes',
]
export const examples = [
  ...starters,
  'Wait for 5% more WSOL',
  'Swap in 2 minutes only if SOL drops 3% within 8 minutes',
  'Compare both pools',
  'What did this wallet buy most recently?',
  'Research the projects behind my holdings and value the portfolio.',
]

type Intent =
  | { kind: 'plan'; plan: Strategy }
  | { kind: 'error'; message: string }
  | { kind: 'yes' | 'approve' | 'quote' | 'cancel' | 'help' | 'research' | 'greeting' | 'chat' }

// Recognize complete requests only. Unrecognized conditions must never become a market order.
export function interpret(input: string, previous?: Strategy): Intent {
  let text = input
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
  if (/^(yes|yep|sure|ok(?:ay)?|go ahead|sounds good|yes please)$/.test(text))
    return { kind: 'yes' }
  if (/^approve( once| swap)?$/.test(text)) return { kind: 'approve' }
  if (/^(no|stop|cancel|never mind|nevermind|start over|new chat)$/.test(text))
    return { kind: 'cancel' }
  if (
    /^(?:(?:hey|hi|hello|yo|howdy)(?: there| refill)?[, ]*)?(?:talk to me|let's chat|can we chat|how are you)?$/.test(
      text,
    ) &&
    text
  )
    return { kind: 'greeting' }
  if (/^(help|examples|more examples|what can i ask|show examples)$/.test(text))
    return { kind: 'help' }
  if (
    /^((ok(?:ay)?|yes),? )?((show( me)?|give me|get|refresh|see)( (the|a|live|best|me|both|current))* (quotes?|pools?|routes?|prices?)|give me|show me|compare( both| the)? (pools|routes)|preview|quotes?)$/.test(
      text,
    )
  )
    return { kind: 'quote' }
  const capped = text.match(
    / (?:with )?(?:max(?:imum)? (?:relay )?fee|fee cap)(?: of)? (0?\.\d{1,6}) usdc$/,
  )
  if (capped) {
    const base = interpret(text.slice(0, -capped[0].length), previous)
    if (base.kind !== 'plan')
      return { kind: 'error', message: 'Try “Swap now with max fee 0.015 USDC”.' }
    const maxFee = Number(capped[1].split('.')[1].padEnd(6, '0'))
    return checked({ ...base.plan, maxFee })
  }
  // Extract the user's decimal exactly once, before parsing time and price conditions.
  const sized = text.match(
    /^((?:(?:please|can you|i want to) )?(?:swap|dca|trade|exchange|convert|buy (?:wsol|sol) with)) ([\d.]+) *usdc\b(.*)$/,
  )
  if (sized) {
    if (/\d *usdc\b/.test(sized[3]))
      return { kind: 'error', message: 'Choose one USDC amount per swap.' }
    try {
      const amount = parseAmount(sized[2])
      const command = sized[1].replace(/ with$/, '') + sized[3]
      const intent = interpret(command, previous)
      if (intent.kind !== 'plan')
        return {
          kind: 'error',
          message: 'Check the direction and conditions. Try “Swap 0.25 USDC for WSOL now”.',
        }
      return checked({ ...intent.plan, amount })
    } catch {
      return { kind: 'error', message: 'Enter a positive USDC amount with up to six decimals.' }
    }
  }
  const editAmount = text.match(/^(?:make it|change (?:the )?amount to) ([\d.]+) *usdc$/)
  if (editAmount && previous) {
    try {
      return checked({ ...previous, amount: parseAmount(editAmount[1]) })
    } catch {
      return { kind: 'error', message: 'Check your USDC amount.' }
    }
  }
  const normalized = text
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (word) =>
      String('zero one two three four five six seven eight nine ten'.split(' ').indexOf(word)),
    )
    .replace(/,\s+/g, ' ')
  const repeated = normalized.match(
    /^(?:please )?(?:swap|dca|buy (?:sol|wsol))(?: (?:for|to|into) (?:wsol|sol))? every (\d+) (?:minutes?|mins?|m) (?:for )?(\d+) (?:times|swaps)(.*)$/,
  )
  if (repeated) {
    const extra = repeated[3]
      ? interpret('swap' + repeated[3])
      : ({ kind: 'plan', plan: immediate } as const)
    if (extra.kind !== 'plan' || extra.plan.cycles)
      return { kind: 'error', message: 'Try “Swap every 2 minutes 3 times”.' }
    return checked({ ...extra.plan, cycles: Number(repeated[2]), interval: Number(repeated[1]) })
  }
  if (topicFor(text)) return { kind: 'chat' }
  if (
    !/\b(swap|sell|trade|send|exchange|transfer|approve|convert|order|buy(?! most recently))\b/.test(
      text,
    ) &&
    !/\b(fees?|relayer|approval|delegate|allowance|slippage|connect|1shot|quote|why|gas)\b/.test(
      text,
    ) &&
    /\b(wallet|portfolio|holdings|projects?|tokens?|history|research|activity)\b/.test(text)
  )
    return { kind: 'research' }

  text = normalized
    .replace(/^(please |can you |i want to |let’s |let's )/, '')
    .replace(/\bpercent\b/g, '%')
    .replace(/(\d) %/g, '$1%')
    .replace(/\b(mins?|minutes?)\b/g, 'minutes')
    .replace(/, /g, ' ')
    .replace(/\bwait for (\d+) minutes\b/g, 'wait $1 minutes')
    .replace(/\bonly swap if\b/g, 'swap if')
    .replace(/\b(\d+)m\b/g, '$1 minutes')
  const plan = { ...(previous ?? immediate) }
  const base =
    /^(?:swap|trade|convert|exchange)(?: usdc)?(?: (?:to|for|into) (?:wsol|wrapped sol|sol))?(?= |$)|^buy (?:wsol|sol)(?: with usdc)?(?= |$)/
  const explicit = base.test(text)
  text = text.replace(base, '').trim()
  if (text === 'now' || text === 'right now' || text === 'best available now')
    return checked({ ...immediate, amount: previous?.amount, maxFee: previous?.maxFee })
  if (!text && explicit) return { kind: 'plan', plan }
  let changed = false
  const strip = (pattern: RegExp, apply: (n: number) => void) => {
    text = text
      .replace(pattern, (_, digits) => {
        apply(Number(digits))
        changed = true
        return ' '
      })
      .trim()
  }
  strip(
    /\b(?:within|over the next|expire after|stop after|within the next) (\d+) minutes\b/,
    (n) => (plan.deadline = n),
  )
  strip(
    /\b(?:in|after|wait|wait for|delay by|make it|start in) (\d+) minutes\b/,
    (n) => (plan.delay = n),
  )
  if (/^(and |then )?swap if /.test(text)) text = text.replace(/^(and |then )?swap if /, 'if ')
  let price = false
  strip(
    /\b(?:(?:only )?(?:if|when|once) (?:the )?(?:w?sol(?: price)?|price|it) (?:drops?|falls?|dips?)(?: by)?|(?:on|after|wait for) a) (\d+)%(?: dip| drop)?(?= |$)/,
    (n) => {
      price = true
      plan.condition = 'drop'
      plan.percent = n
    },
  )
  if (!price)
    strip(
      /\b(?:wait for |only if i get |if i get |when i get )?(\d+)% more (?:wsol|sol)\b/,
      (n) => {
        plan.condition = 'more'
        plan.percent = n
      },
    )
  if (!explicit && changed && /^(?:and |then |and then )?(?:swap|buy sol|buy wsol)$/.test(text))
    text = ''
  if (!changed || (text && text !== 'and' && text !== 'then')) return { kind: 'chat' }
  return checked(plan)
}

function checked(plan: Strategy): Intent {
  try {
    return { kind: 'plan', plan: validateStrategy(plan) }
  } catch (error) {
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : 'Check your timing and percentage.',
    }
  }
}
