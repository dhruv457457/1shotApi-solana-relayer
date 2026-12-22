import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ExecutionCard, Countdown, useExecutionFeed } from '../agent/execution'
import { running, swapStatus } from '../agent/activity-center'
import { TaskList } from '../agent/checklist'
import { useTaskPlan } from '@/hooks/useTaskPlan'
import { organize, exampleReply } from '@/lib/agent/tasks'
import { Activity, ArrowUpRight, RotateCcw, Maximize2, Minimize2, ListChecks } from 'lucide-react'
import type { useResearch } from '@/hooks/useResearch'
import type { useSwap } from '@/hooks/useSwap'
import type { WalletSession, Run, Budget, Execution } from '@/types/type'
import { topicFor } from '@/lib/swap/capabilities'
import { interpret, examples } from '@/lib/swap/chat'
import {
  requiresAgent,
  inputLabel,
  parseAmount,
  immediate,
  explain,
  type Strategy,
} from '@/lib/swap/strategy'
import type { Advice } from '@/lib/swap/advisor'
import { dataQueries, labelFor, type Call } from '@/lib/insights/tools'
import { lookup, type Lookup } from '@/lib/insights/stream'
import { Progress, ToolCard, type ToolCardData } from '../tools/tool-card'
import { Composer } from './composer'
import { SwapOptions, validAmount } from '../swap/options'
import { SwapPanel } from '../swap/swap-panel'
import { Task } from './task'

type Props = {
  wallet: WalletSession
  swaps: ReturnType<typeof useSwap>
  research: ReturnType<typeof useResearch>
  disabled: boolean
  connect: () => Promise<void>
  busy: string
  problem: string
  run: Run
  receipts?: Execution[]
  openActivity: () => void
  openBudget: () => void
  auto: boolean
  pending: boolean
  budget?: Budget
  credits: number | null
  refreshCredits: () => void
  clear: () => void
}

function Reply({ text }: { text: string }) {
  return (
    <div className="reply">
      <span className="brand" aria-hidden="true">
        <i />
      </span>
      <p>
        {text.split(' ').map((word, i) => (
          <span key={i} style={{ animationDelay: i * 19 + 'ms' }}>
            {word}{' '}
          </span>
        ))}
      </p>
    </div>
  )
}

export function Conversation({
  wallet,
  swaps,
  research,
  disabled,
  connect,
  busy,
  problem,
  run,
  clear,
  credits,
  refreshCredits,
  receipts,
  openActivity,
  openBudget,
  auto,
  pending,
  budget: agentBudget,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const [followUps, setFollowUps] = useState<string[]>([])
  const [showExamples, setShowExamples] = useState(false)
  const [messages, setMessages] = useState<
    {
      event?: Execution
      user?: string
      reply?: string
      card?: ToolCardData
      steps?: string[]
      running?: boolean
    }[]
  >([])
  useExecutionFeed(receipts, (batch) =>
    setMessages((list) => [...list, ...batch.map((event) => ({ event }))]),
  )
  const [explanation, setExplanation] = useState('')
  const [draft, setDraft] = useState('')
  const [plan, setPlan] = useState<Strategy>()
  const [quoteId, setQuoteId] = useState('')
  const [taskId, setTaskId] = useState('')
  const [needsWallet, setNeedsWallet] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const { swap, strategies, mode, setMode, canQuote, action } = swaps
  const [amount, setAmount] = useState('')
  const activeSwap = strategies[0]
  const working = !!activeSwap
  const { data } = research
  const [online, setOnline] = useState<boolean>()
  const ai = online ?? !!data?.chatEnabled
  const current = data?.run
  const task =
    current &&
    (current.id === taskId ||
      (!['review', 'revoked'].includes(current.state) &&
        !(current.budgetId && ['done', 'failed'].includes(current.state))))
      ? current
      : null
  const quote = swap && (swap.id === quoteId || !canQuote) ? swap : null
  const locked = disabled || swaps.locked
  const thread = !!(messages.length || task || quote || working)
  const waiting = busy || swaps.busy
  const error = swaps.error || problem
  const review = quote?.state === 'review'
  const paused = !!activeSwap?.budgetId && (agentBudget?.paused || agentBudget?.expired)
  const canPlan = canQuote && !task
  const showQuote =
    quote &&
    !running(quote) &&
    (review ||
      !canQuote ||
      quote.state === 'failed' ||
      quote.state === 'stopped' ||
      !messages.length)
  const blockedMessage = working
    ? 'This strategy uses a one-off delegation. Use a shared agent budget to run multiple strategies together.'
    : task
      ? 'Finish or close the research task before starting another plan.'
      : 'Close the previous permission before starting a new swap.'
  const tasks = useTaskPlan(say, propose, run)
  const showingPlan = !!tasks.list && tasks.visible
  const showHelp = showExamples && !plan && !quote && !task
  const changes = [
    plan?.delay || (plan?.deadline && plan.deadline <= 2) ? 'Swap now' : 'In 2 minutes',
    plan?.condition === 'more' ? 'If SOL drops 5%' : 'Wait for 5% more WSOL',
  ]
  const suggestions =
    tasks.draft && !plan && tasks.visible
      ? [exampleReply(tasks.draft)]
      : showHelp
        ? [
            'Show SOL price',
            'Show my 7-day wallet report',
            'Swap every 2 minutes 3 times',
            'Swap now with max fee 0.015 USDC',
            ...examples,
          ]
        : !plan || !canPlan
          ? followUps
          : review
            ? [ai ? 'Explain this quote' : changes[0], changes[1], 'Cancel']
            : ['Show live quotes', ...changes]

  useEffect(() => {
    const el = log.current
    if (!el) return
    const lastResult = messages.at(-1)?.card
    const card = showingPlan
      ? el.querySelector<HTMLElement>('.checklist')
      : lastResult
        ? el.querySelector<HTMLElement>('.insight:last-of-type')
        : review && !explanation && el.querySelector<HTMLElement>('.quote')
    const cardTop = card
      ? card.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
      : el.scrollHeight
    el.scrollTo({
      top: Math.max(0, cardTop - 12),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [
    messages,
    tasks.visible,
    tasks.selected,
    showingPlan,
    expanded,
    plan,
    quote?.id,
    quote?.state,
    task?.state,
    task?.id,
    waiting,
    error,
    explanation,
    review,
  ])

  function reset(input = '') {
    tasks.clear()
    setExpanded(false)
    clear()
    swaps.clearError()
    setExplanation('')
    setShowExamples(false)
    setFollowUps([])
    setDraft(input)
    setTaskId('')
    setQuoteId('')
    setPlan(undefined)
    setMessages([])
    setNeedsWallet(false)
  }

  function say(reply: string) {
    setMessages((list) => [...list, { reply }])
  }

  async function swapAction(name: 'approve' | 'stop' | 'revoke') {
    await action(name)
    tasks.unselect()
    if (tasks.list) tasks.show(true)
    setFollowUps([])
    setPlan(undefined)
    setExplanation('')
  }

  async function compare(strategy: Strategy) {
    if (!canPlan) return say(blockedMessage)
    if (!validAmount(amount)) return say('Check the USDC amount before getting quotes.')
    strategy = { ...strategy, amount: parseAmount(amount) }
    setPlan(strategy)
    setExplanation('')
    setQuoteId('')
    if (!wallet.address) {
      setNeedsWallet(true)
      say(
        'Connect your 1Shot Wallet so I can check your Devnet token accounts and compare both pools for free.',
      )
      return
    }
    setNeedsWallet(false)
    const id = await action('preview', strategy)
    if (id) {
      tasks.show(false)
      setQuoteId(id)
      tasks.bind(id, strategy)
    }
  }

  const afterConnect = useEffectEvent(() => {
    if (needsWallet && wallet.address && plan && !locked && canPlan) void compare(plan)
  })
  useEffect(() => {
    if (!needsWallet || !wallet.address || locked) return
    const timer = setTimeout(afterConnect, 0)
    return () => clearTimeout(timer)
  }, [wallet.address, needsWallet, locked])

  function propose(strategy: Strategy) {
    if (!canPlan) return say(blockedMessage)
    setQuoteId('')
    setPlan(strategy)
    setAmount(inputLabel(strategy))
    if (requiresAgent(strategy)) setMode('autonomous')
    else if (strategy.maxFee && mode === 'standard') setMode('relayer')
    say(explain(strategy) + ' Want to see live quotes?')
  }

  async function askModel(question: string) {
    const explaining = review && question.toLowerCase() === 'explain this quote'
    const topic = topicFor(question)
    if (!explaining) {
      setQuoteId('')
      if (!topic || topic === 'limits' || topic === 'pricing') setPlan(undefined)
    }
    const recent = messages
      .filter((m) => m.reply || m.user)
      .slice(-4)
      .map(({ user, reply }) => (user ? 'User: ' + user : 'Refill: ' + reply))
    await run(
      topic === 'market' ? 'Checking Coinbase…' : topic ? 'Looking up app details…' : 'Thinking…',
      async () => {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, recent, plan, quoteId: review ? quote.id : undefined }),
        }).catch(() => null)
        if (!response?.ok) {
          if (response?.status !== 400) setOnline(false)
          const problem = await response?.json().catch(() => null)
          throw new Error(
            problem?.error || 'Could not reach AI chat. Send your message again to retry.',
          )
        }
        if (!topic) setOnline(true)
        const result: Advice = await response.json()
        if (result.kind === 'plan') return propose(result.plan)
        if (explaining) setExplanation(result.text)
        else {
          setFollowUps(result.suggestions ?? [])
          say(result.text)
        }
      },
    )
  }

  async function runTools(request: Lookup, index?: number) {
    if (locked) return
    tasks.show(false)
    setFollowUps([])
    setShowExamples(false)
    setNeedsWallet(false)
    let outcome: 'done' | 'partial' | 'error' = 'error'
    if (index !== undefined) tasks.track(index, 'running')
    const steps: string[] = []
    const progress = { steps: [] as string[], running: true }
    setMessages((list) => [...list, progress])
    await run('Running tools…', async () => {
      let current = progress
      try {
        for await (const event of lookup(wallet.address || '', request)) {
          if (event.type === 'step') {
            steps.push(event.label)
            const prev = current
            const next = { steps: [...steps], running: true }
            current = next
            setMessages((list) => list.map((m) => (m === prev ? next : m)))
          } else if (event.type === 'error') say(event.message)
          else {
            if (event.type === 'result') {
              outcome =
                event.result.kind === 'activity' && (event.result.partial || event.result.missing)
                  ? 'partial'
                  : 'done'
              refreshCredits()
              if ('call' in request)
                setMessages((list) =>
                  list.filter((m) => m.card?.type !== 'offer' || m.card.id !== request.id),
                )
            }
            setMessages((list) => [...list, { card: event }])
          }
        }
      } finally {
        if (index !== undefined) tasks.track(index, outcome)
        setMessages((list) =>
          list.flatMap((m) =>
            m === current ? (steps.length ? [{ steps, running: false }] : []) : [m],
          ),
        )
      }
    })
  }

  function load(call: Call, id: string = crypto.randomUUID()) {
    setMessages((list) => [...list, { user: labelFor(call) }])
    return runTools({ call, id })
  }

  function chooseTask(index: number) {
    if (locked || !tasks.list) return
    const item = tasks.list.items[index]
    if (item.kind === 'swap' && item.id) {
      if (swap?.id === item.id && swap.state === 'review') {
        setQuoteId(item.id)
        setPlan(swap.plan)
        setAmount(inputLabel(swap.plan))
        setMode(swap.mode)
        tasks.show(false)
        return
      }
      return openActivity()
    }
    if (!wallet.address && !(item.kind === 'read' && item.call.name === 'sol_chart'))
      return connect()
    if (item.kind === 'budget' || item.kind === 'refill') return openBudget()
    if (tasks.list.owner && tasks.list.owner !== wallet.address)
      return say('Reconnect the original wallet or start a new plan.')
    if (item.kind === 'read') {
      tasks.show(false)
      return runTools({ call: item.call, id: crypto.randomUUID() }, index)
    }
    if (item.kind === 'swap') {
      if (
        agentBudget &&
        (!agentBudget.swaps ||
          agentBudget.expired ||
          agentBudget.paused ||
          agentBudget.owner !== wallet.address ||
          !agentBudget.remaining)
      )
        return openBudget()
      if (review) return say('Finish or cancel the current quote before reviewing another swap.')
      if (!canPlan) return say(blockedMessage)
      setPlan(undefined)
      setQuoteId('')
      tasks.choose(index, item)
    }
  }

  async function send(text: string, budget = 1_000_000) {
    if (locked) return
    const intent = interpret(
      text,
      plan && validAmount(amount) ? { ...plan, amount: parseAmount(amount) } : plan,
    )
    const smallTalk = !plan && !quote && (intent.kind === 'yes' || /^no[.!?]?$/i.test(text))
    if (
      working &&
      (!plan || /^stop/i.test(text)) &&
      /^(?:stop|cancel)(?: (?:the )?(?:strategy|swaps?))?[.!]?$/i.test(text.trim())
    ) {
      setDraft('')
      if (strategies.length > 1) {
        openActivity()
        return say('Choose the strategy to stop in Activity.')
      }
      if (activeSwap && ['watching', 'checking'].includes(activeSwap.state))
        return action('stop', undefined, activeSwap.id)
      return say('This transaction is already in progress. Check Activity for confirmation.')
    }
    if (intent.kind === 'cancel' && plan) {
      tasks.release()
      tasks.show(true)
      setDraft('')
      setQuoteId('')
      setPlan(undefined)
      setExplanation('')
      setNeedsWallet(false)
      setFollowUps([])
      return say('Draft cancelled. Existing strategies are unchanged.')
    }
    if (intent.kind === 'cancel' && !smallTalk) return reset()
    clear()
    swaps.clearError()
    setDraft('')
    setExplanation('')
    setNeedsWallet(false)
    setMessages((list) => [...list, { user: text }])
    if (
      tasks.list &&
      /^(?:show |open )?(?:my |the )?(?:plan|checklist|tasks|task list|progress)[.!?]?$/i.test(text)
    ) {
      tasks.show(true)
      return
    }
    if (
      tasks.list &&
      /^(?:check |show |what is )?(?:my |the )?(?:budget|agent budget|delegation|auto[ -]?refill)[?.!]*$/i.test(
        text,
      ) &&
      tasks.list.items.some((row) => row.kind === (/refill/i.test(text) ? 'refill' : 'budget'))
    ) {
      tasks.show(true)
      return
    }
    if (tasks.answer(text)) return
    const items = organize(text)
    if (items) {
      if (review) return say('Finish or cancel the current quote before creating a new plan.')
      setPlan(undefined)
      setQuoteId('')
      setShowExamples(false)
      setFollowUps([])
      if (
        agentBudget &&
        agentBudget.owner === wallet.address &&
        agentBudget.remaining > 0 &&
        !agentBudget.paused &&
        !agentBudget.expired &&
        items.some((i) => i.kind === 'budget')
      ) {
        say(
          'Your ' +
            agentBudget.amount / 1e6 +
            ' USDC budget is already active. ' +
            (agentBudget.remaining - agentBudget.scheduled) / 1e6 +
            ' USDC is available for new tasks.',
        )
      }
      return tasks.begin(items, wallet.address, receipts?.[0]?.sequence ?? 0, ai)
    }
    if (text.length > 300)
      return say(
        'Try a list with one task per line. For regular chat, keep your message under 300 characters.',
      )
    if (tasks.draft && /^(yes|ok|okay|approve|go ahead|show live quotes)$/i.test(text))
      return say('I still need the swap details before I can get a quote.')
    if (
      tasks.draft &&
      !dataQueries(text).length &&
      intent.kind !== 'plan' &&
      intent.kind !== 'greeting'
    ) {
      return say(
        'I couldn’t match that to the requested swap. Try “' +
          exampleReply(tasks.draft) +
          '” or choose another task.',
      )
    }
    if (tasks.draft && intent.kind === 'plan')
      return say(
        'To finish this task, reply with the missing details, for example “' +
          exampleReply(tasks.draft) +
          '”.',
      )
    if (intent.kind === 'plan' && tasks.list && !plan) {
      tasks.unselect()
      tasks.show(false)
    }
    if (
      /^(?:(?:show|check|what is|what’s|what's) )?(?:my |the )?(?:agent budget|remaining budget|spending limit|budget|allowance)[?.!]*$/i.test(
        text,
      )
    ) {
      setPlan(undefined)
      setQuoteId('')
      setFollowUps([])
      return say(
        agentBudget
          ? 'Refill has ' +
              agentBudget.remaining / 1e6 +
              ' of ' +
              agentBudget.amount / 1e6 +
              ' USDC left in this session. ' +
              (agentBudget.expired
                ? 'The budget has expired.'
                : agentBudget.paused
                  ? 'The agent is paused.'
                  : 'The app limit ends ' + new Date(agentBudget.expires).toLocaleString() + '.') +
              ' Open Agent budget to review or revoke it.'
          : 'Open Agent budget in the header to approve 1, 5 or 10 Devnet USDC once. You choose the actions and expiry.',
      )
    }
    setShowExamples(intent.kind === 'help')
    setFollowUps([])
    if (
      topicFor(text) !== 'pricing' &&
      (intent.kind === 'chat' ||
        intent.kind === 'research' ||
        (intent.kind === 'quote' && !plan)) &&
      dataQueries(text).length
    )
      return runTools({ question: text })
    // A tab can outlive the settings it received when research first loaded.
    if (intent.kind === 'greeting') return say('Hey! What would you like to check on Solana?')
    if (smallTalk || intent.kind === 'chat') return askModel(text)
    if (intent.kind === 'error') {
      setQuoteId('')
      setPlan(undefined)
      say(intent.message)
      return
    }
    if (intent.kind === 'help') {
      setPlan(undefined)
      setQuoteId('')
      say('Check a price, review wallet activity, or plan a swap with a timer and price target.')
      return
    }
    if (intent.kind === 'research') {
      if (task || research.waiting) return say('Finish or close the current research task first.')
      setPlan(undefined)
      setQuoteId('')
      return run('Planning your research…', async () => {
        setTaskId(await research.plan(text, budget))
        say(
          'These services use sample data. Payments use Devnet USDC. Review the recipient and limit before approving.',
        )
      })
    }
    if (intent.kind === 'plan' || (intent.kind === 'quote' && !plan)) {
      const next = intent.kind === 'plan' ? intent.plan : immediate
      return propose(next)
    }
    if (!plan) {
      say('Start with a swap request so we can review a plan first.')
      return
    }
    if (review && (intent.kind === 'approve' || intent.kind === 'yes')) {
      if (tasks.list)
        return say('Use the action on the quote to confirm exactly which swap to run.')
      if (wallet.address !== quote.buyer)
        return say('Reconnect the quoted wallet or request a new quote.')
      await swapAction('approve')
      return
    }
    await compare(plan)
  }

  const placeholder = !thread
    ? 'Ask about SOL, your wallet, or a swap…'
    : working
      ? 'Ask about SOL or your wallet while I work…'
      : review
        ? 'Approve or change the plan…'
        : plan
          ? 'Ask for quotes or change the timing…'
          : 'Ask a question or describe a swap…'

  return (
    <main
      onKeyDown={(event) => {
        if (event.key === 'Escape') setExpanded(false)
      }}
      className={thread ? 'conversation' : ''}
      data-expanded={(thread && expanded) || undefined}
    >
      {!thread ? (
        <>
          <h1>
            One agent. <em>Zero SOL.</em>
          </h1>
          <p className="intro">Track SOL, review your wallet and automate swaps with USDC.</p>
        </>
      ) : (
        <>
          <div className="thread-head">
            <span>
              Refill{' '}
              <small>
                {ai ? 'OpenRouter · ' : online === false ? 'Chat offline · ' : ''}Solana Devnet
              </small>
            </span>
            <div className="thread-actions">
              {tasks.list && (
                <button
                  type="button"
                  aria-label="Task plan"
                  aria-expanded={tasks.visible}
                  onClick={() => tasks.show(!tasks.visible)}
                >
                  <ListChecks size={16} />
                  <span>Plan</span>
                </button>
              )}
              {canPlan && (
                <button aria-label="New chat" disabled={locked} onClick={() => reset()}>
                  <RotateCcw size={14} />
                  <span>New chat</span>
                </button>
              )}
              <button
                aria-label={expanded ? 'Restore chat' : 'Expand chat'}
                title={expanded ? 'Restore chat' : 'Expand chat'}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            </div>
          </div>
          {(working || research.waiting) && (
            <div className="strategy-strip">
              <button onClick={openActivity}>
                <Activity size={15} />
                {strategies.length > 1 ? (
                  <b>{strategies.length} active strategies · View activity</b>
                ) : activeSwap ? (
                  <>
                    <b>
                      {inputLabel(activeSwap.plan)} USDC · {(activeSwap.fills?.length ?? 0) + 1}/
                      {activeSwap.plan.cycles ?? 1}
                    </b>
                    <span>
                      {activeSwap.state !== 'watching' ? (
                        swapStatus(activeSwap)
                      ) : paused ? (
                        'Paused'
                      ) : activeSwap.notBefore ? (
                        <Countdown until={activeSwap.notBefore} />
                      ) : (
                        'Monitoring pools'
                      )}
                    </span>
                  </>
                ) : (
                  <b>Research running</b>
                )}
              </button>
              {strategies.length === 1 &&
                activeSwap &&
                ['checking', 'watching'].includes(activeSwap.state) && (
                  <button
                    disabled={swaps.locked}
                    onClick={() => action('stop', undefined, activeSwap.id)}
                  >
                    Stop strategy
                  </button>
                )}
            </div>
          )}
          <div className="transcript" ref={log} role="log" aria-label="Conversation">
            {!messages.length && working && (
              <Reply text="Your swaps are still running. Open Activity to see each strategy and its receipts." />
            )}
            {messages.map((message, index) =>
              message.event ? (
                <ExecutionCard
                  key={message.event.signature}
                  event={message.event}
                  current={strategies.find((s) => s.id === message.event?.swap?.id)}
                  paused={paused}
                />
              ) : message.card ? (
                <ToolCard
                  key={index}
                  data={message.card}
                  address={wallet.address}
                  disabled={locked}
                  connect={connect}
                  credits={credits}
                  load={load}
                />
              ) : message.steps ? (
                <Progress key={index} steps={message.steps} running={!!message.running} />
              ) : message.user ? (
                <div className="bubble" key={index}>
                  {message.user}
                </div>
              ) : (
                <Reply key={index} text={message.reply!} />
              ),
            )}
            {tasks.list && tasks.visible && (
              <TaskList
                list={tasks.list}
                owner={wallet.address}
                budget={agentBudget}
                auto={auto}
                pending={pending}
                credits={credits}
                receipts={receipts}
                strategies={strategies}
                latest={swap}
                issues={swaps.failures}
                stopped={swaps.stopped}
                selected={tasks.selected}
                disabled={locked}
                choose={chooseTask}
                hide={() => tasks.show(false)}
              />
            )}
            {plan && canPlan && !review && (
              <SwapOptions
                plan={plan}
                amount={amount}
                mode={mode}
                disabled={locked}
                edit={(value) => {
                  swaps.clearError()
                  setAmount(value)
                }}
                select={(next) => {
                  swaps.clearError()
                  setMode(next)
                }}
              />
            )}
            {review && (
              <Reply
                key={'preview-' + quote.id}
                text={
                  tasks.list
                    ? 'Review this swap and its fees. Use the button below to start only this task.'
                    : quote.mode !== 'autonomous'
                      ? 'Check the total and sign this swap in your wallet. No delegation is needed.'
                      : BigInt(quote.routes[0].output) < BigInt(quote.minimum)
                        ? 'The best quote is below your target. Once started, I’ll wait for your minimum.'
                        : quote.budgetId
                          ? 'Your agent budget covers this plan. Choose Run with budget or say “yes” to start it without another wallet signature.'
                          : 'Here’s the best available quote. Say “yes” or tap Approve once to open your wallet.'
                }
              />
            )}
            {showQuote && quote && (
              <SwapPanel
                key={quote.id}
                swap={quote}
                budget={agentBudget}
                address={wallet.address}
                disabled={locked}
                connect={connect}
                action={swapAction}
                edit={() => {
                  setQuoteId('')
                  setPlan(quote.plan)
                  setAmount(inputLabel(quote.plan))
                  setMode(quote.mode)
                  setExplanation('')
                }}
                refresh={() => compare(quote.plan)}
              />
            )}
            {review && explanation && <Reply text={explanation} />}
            {task && !research.waiting && (
              <Task
                key={task.id}
                budget={agentBudget}
                run={task}
                question={data?.question ?? ''}
                recipient={agentBudget?.merchant || data?.recipient || ''}
                address={wallet.address}
                disabled={locked}
                connect={connect}
                authorize={(merchant, revoke) =>
                  run(
                    agentBudget && !revoke ? 'Checking budget…' : 'Waiting for 1Shot Wallet…',
                    () => research.authorize(wallet, merchant, revoke),
                  )
                }
                edit={() => reset(task.state === 'review' ? data?.question : '')}
              />
            )}
            {waiting && waiting !== 'Running tools…' && (
              <div className="thinking">
                <i />
                <i />
                <i />
                {waiting}
              </div>
            )}
            {!waiting && suggestions.length > 0 && (
              <div className={'replies' + (showHelp ? ' help-list' : '')}>
                {needsWallet && !wallet.address ? (
                  <button className="dark" disabled={locked} onClick={connect}>
                    Connect &amp; compare
                  </button>
                ) : (
                  suggestions.map((prompt) => (
                    <button
                      key={prompt}
                      disabled={
                        locked || (!!plan && !validAmount(amount) && prompt === 'Show live quotes')
                      }
                      onClick={() => send(prompt)}
                    >
                      {prompt}
                      <ArrowUpRight size={13} />
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </>
      )}
      {error && !waiting && (
        <div className="chat-error" role="alert">
          {error}
        </div>
      )}
      <Composer
        ai={ai}
        question={draft}
        change={setDraft}
        send={send}
        thread={thread}
        disabled={locked}
        placeholder={
          tasks.draft
            ? tasks.visible
              ? 'Reply with the missing details…'
              : 'Continue your plan or ask a question…'
            : placeholder
        }
      />
      {!thread && (
        <div className="status" role="status">
          {waiting || 'USDC → WSOL · Test tokens only'}
          {current?.state === 'review' && (
            <button className="resume" onClick={() => setTaskId(current.id)}>
              Resume research <ArrowUpRight size={14} />
            </button>
          )}
          {swap?.state === 'done' && (
            <button className="resume" onClick={() => setQuoteId(swap.id)}>
              Last swap <ArrowUpRight size={14} />
            </button>
          )}
        </div>
      )}
    </main>
  )
}
