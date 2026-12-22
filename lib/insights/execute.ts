import { isAddress } from '@solana/kit'
import { chargeTool, user } from '../database'
import { balances } from '../solana/devnet'
import { periodReport } from './activity'
import { chart } from './chart'
import { selectTools } from './openrouter'
import { costOf, dataQueries, labelFor, validateCall, type Call, type ToolEvent } from './tools'

function tool(name: Call['name'], description: string, properties: object) {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: {
        type: 'object',
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      },
    },
  }
}
const catalog = [
  tool('sol_chart', 'SOL/USD spot and price history', {
    range: { type: 'string', enum: ['1H', '1D', '7D'] },
  }),
  tool('wallet_report', 'Recent wallet activity, fees and transaction counts', {
    days: { type: 'integer', enum: [7, 10, 30] },
  }),
  tool('wallet_balances', 'Current Devnet SOL, USDC and allowance', {}),
]

export async function planReads(
  question: string,
  step: (message: string) => void,
): Promise<Call[]> {
  const local = dataQueries(question)
  // A single known query needs neither a model nor a second completion.
  if (local.length === 1) {
    step('Local lookup · ' + labelFor(local[0]))
    return local
  }
  if (process.env.OPENROUTER_API_KEY) {
    step('Selecting tools with OpenRouter')
    try {
      const selected: Call[] = (await selectTools(question, catalog)).map(validateCall)
      if (selected.length && selected.length <= catalog.length) {
        const calls = new Map(selected.map((call) => [call.name, call]))
        for (const call of local) if (!calls.has(call.name)) calls.set(call.name, call)
        step('Selected ' + [...calls.values()].map(labelFor).join(' + '))
        return [...calls.values()]
      }
    } catch {
      step('Model unavailable · using local tools')
    }
  }
  if (!local.length) throw new Error('Ask for a SOL chart, wallet balances or a 7-day report.')
  return local
}

export async function executeRead(
  session: string,
  owner: string,
  call: Call,
  request: string | undefined,
  emit: (event: ToolEvent) => void,
  signal: AbortSignal,
) {
  const cost = costOf(call)
  const step = (label: string) => emit({ type: 'step', label })
  if (!request && (cost || (call.name !== 'sol_chart' && !owner))) {
    emit({ type: 'offer', call, id: crypto.randomUUID() })
    return
  }
  if (call.name !== 'sol_chart' && !isAddress(owner))
    throw new Error('Connect a Devnet wallet first.')
  if ((user(session)?.balance ?? 0) < cost)
    throw new Error('Insufficient credits. Open Credits to refill.')
  step(
    call.name === 'sol_chart'
      ? 'Fetching Coinbase trades and candles'
      : call.name === 'wallet_report'
        ? 'Reading wallet and USDC history'
        : 'Reading Devnet balances',
  )
  try {
    const result =
      call.name === 'sol_chart'
        ? await chart(call.range)
        : call.name === 'wallet_report'
          ? await periodReport(owner, call.days, step)
          : { kind: 'balance' as const, owner, ...(await balances(owner)) }
    signal.throwIfAborted()
    const debit = result.kind === 'activity' && (result.partial || result.missing) ? 0 : cost
    if (debit && request) chargeTool(session, request, labelFor(call), debit)
    emit({ type: 'result', result, cost: debit, balance: user(session)!.balance })
  } catch (error) {
    if (error instanceof Error && /^(Already processed|Insufficient credits)/.test(error.message))
      throw error
    throw new Error('Could not verify ' + labelFor(call) + '. Try again shortly. No new charge.')
  }
}
