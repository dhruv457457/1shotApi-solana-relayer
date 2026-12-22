import { checklistExample, maxMessage } from '@/lib/agent/tasks'
import { useState } from 'react'
import {
  ArrowUp,
  ArrowLeftRight,
  ArrowUpRight,
  ChartSpline,
  ChevronDown,
  CircleDollarSign,
  Flame,
  Orbit,
  Sun,
  ChartColumn,
  Lightbulb,
} from 'lucide-react'
import type { Tool } from '@/lib/research/catalog'
import { dataQueries } from '@/lib/insights/tools'
import { topicFor } from '@/lib/swap/capabilities'
import { combinedExample, examples, interpret } from '@/lib/swap/chat'

export function ToolMark({ tool }: { tool: Tool }) {
  const Icon = { helius: Sun, jupiter: Orbit, firecrawl: Flame }[tool]
  return (
    <span className={'tool-mark ' + tool}>
      <Icon size={19} strokeWidth={2.2} />
    </span>
  )
}

const cards = [
  {
    icon: ChartSpline,
    name: 'SOL price',
    hint: 'Live USD chart',
    prompt: 'Show me the SOL price chart',
  },
  {
    icon: ChartColumn,
    name: 'Wallet report',
    hint: 'Last 7 days',
    prompt: 'Show my 7-day wallet report',
  },
  {
    icon: ArrowLeftRight,
    name: 'Plan a swap',
    hint: 'Compare pools',
    prompt: 'Swap 0.10 USDC for WSOL now',
  },
]

type Props = {
  disabled: boolean
  question: string
  change: (value: string) => void
  send: (text: string, budget?: number) => void
  thread: boolean
  ai: boolean
  placeholder: string
}

export function Composer({ question, change, disabled, send, thread, ai, placeholder }: Props) {
  const [budget, setBudget] = useState(1_000_000)
  const [expanded, setExpanded] = useState(false)
  const intent = interpret(question).kind
  const research = intent === 'research' && !dataQueries(question).length
  const prompts = [
    checklistExample,
    combinedExample,
    'Swap every 2 minutes 3 times',
    'Swap now with max fee 0.015 USDC',
    'Show my balances',
    ...(ai
      ? [
          'Show my balances and the SOL price',
          'How can I customize a swap?',
          'How do relay fees work?',
          'Give it three minutes before starting, then buy wrapped SOL only if the price is down four percent. Give up at minute nine.',
          ...examples.slice(1),
        ]
      : examples.slice(1)),
  ]
  const ready = !!question.trim() && question.length <= maxMessage && !disabled

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) {
          setExpanded(false)
          send(question.trim(), budget)
        }
      }}
    >
      <div className="glass">
        <textarea
          aria-label="Message Refill"
          value={question}
          placeholder={placeholder}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="task-actions">
          {question.length > maxMessage ? (
            <small role="alert">
              Shorten this message by {question.length - maxMessage} characters.
            </small>
          ) : research ? (
            <label className="budget">
              <CircleDollarSign size={17} /> Budget
              <select
                aria-label="Maximum budget in USDC"
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
              >
                <option value={250000}>0.25 USDC</option>
                <option value={500000}>0.50 USDC</option>
                <option value={1000000}>1.00 USDC</option>
              </select>
              <ChevronDown size={14} />
            </label>
          ) : !thread &&
            question.trim() &&
            !topicFor(question) &&
            (intent === 'chat' || intent === 'greeting') ? (
            <small className="chat-provider">OpenRouter · Omit secrets</small>
          ) : (
            !thread && (
              <button
                type="button"
                className="inspire"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                <Lightbulb size={17} /> {expanded ? 'Hide examples' : 'More examples'}{' '}
                <ChevronDown size={14} />
              </button>
            )
          )}
          <button className="dark send" aria-label="Send message" disabled={!ready}>
            {!thread && 'Send'}
            <ArrowUp size={18} />
          </button>
        </div>
      </div>
      {!thread &&
        (expanded ? (
          <div className="prompts glass">
            {prompts.map((prompt) => (
              <button
                type="button"
                key={prompt}
                onClick={() => {
                  change(prompt)
                  setExpanded(false)
                }}
              >
                {prompt}
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        ) : (
          <div className="suggestions">
            {cards.map(({ icon: Icon, name, hint, prompt }) => (
              <button key={name} type="button" disabled={disabled} onClick={() => send(prompt)}>
                <span className="tool-mark">
                  <Icon size={19} />
                </span>
                <span>
                  {name}
                  <small>{hint}</small>
                </span>
              </button>
            ))}
          </div>
        ))}
    </form>
  )
}
