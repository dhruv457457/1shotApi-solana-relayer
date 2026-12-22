import { randomBytes, randomUUID } from 'node:crypto'
import { INPUT } from './swap/config'
import { DatabaseSync } from 'node:sqlite'
import { CREDIT_PRICE, CREDITS_PER_PACK, REFILL_THRESHOLD } from './config'
import type {
  Execution,
  AgentActivity,
  Budget,
  Policy,
  Account,
  Dashboard,
  Entry,
  Order,
  SavedOrder,
} from '@/types/type'

export const db = new DatabaseSync(process.env.REFILL_DB || 'credits.sqlite')
db.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS swaps (
    id TEXT PRIMARY KEY, session TEXT NOT NULL, data TEXT NOT NULL, seed BLOB,
    revision INTEGER DEFAULT 0, active INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS executions (
    sequence INTEGER PRIMARY KEY, session TEXT NOT NULL, signature TEXT NOT NULL,
    amount INTEGER NOT NULL, fee INTEGER NOT NULL, details TEXT NOT NULL,
    UNIQUE(session,signature)
  );
  CREATE INDEX IF NOT EXISTS recent_executions ON executions(session,sequence);
  CREATE TABLE IF NOT EXISTS credit_fees (
    id TEXT PRIMARY KEY REFERENCES orders(id), fee INTEGER NOT NULL, receiver TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tool_usage (
    session TEXT, request TEXT, PRIMARY KEY(session,request)
  );
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, balance INTEGER DEFAULT 4 CHECK (balance >= 0),
    seed BLOB, owner TEXT, merchant TEXT, active INTEGER DEFAULT 0, error TEXT
  );
  CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY REFERENCES orders(id), policy TEXT NOT NULL, remaining INTEGER NOT NULL,
    expires INTEGER, live INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS budget_debits (
    request TEXT PRIMARY KEY, budget TEXT NOT NULL, purpose TEXT NOT NULL, units INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity (
    session TEXT, label TEXT, delta INTEGER, time INTEGER, signature TEXT UNIQUE
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, session TEXT, action TEXT, buyer TEXT, merchant TEXT, delegate TEXT,
    automated INTEGER, created INTEGER, state TEXT, task TEXT, signature TEXT UNIQUE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON orders(session)
    WHERE state IN ('sending','submitted');
`)

export function atomic(work: () => void) {
  db.exec('BEGIN IMMEDIATE')
  try {
    work()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Previous workshops used session as the primary key. Keep existing approvals and receipts.
atomic(() => {
  if (db.prepare("SELECT 1 FROM pragma_table_info('swaps') WHERE name='session' AND pk=1").get()) {
    db.exec(`
      ALTER TABLE swaps RENAME TO old_swaps;
      CREATE TABLE swaps (
        id TEXT PRIMARY KEY, session TEXT NOT NULL, data TEXT NOT NULL, seed BLOB,
        revision INTEGER DEFAULT 0, active INTEGER DEFAULT 0
      );
      INSERT INTO swaps SELECT id,session,json_set(data,'$.mode','autonomous'),seed,revision,active FROM old_swaps;
      DROP TABLE old_swaps;
    `)
  }
  db.exec(`CREATE TABLE IF NOT EXISTS swap_messages(
    id TEXT PRIMARY KEY REFERENCES swaps(id) ON DELETE CASCADE,
    request TEXT NOT NULL, wire TEXT NOT NULL, context TEXT NOT NULL, expires INTEGER NOT NULL
  )`)
  db.exec('CREATE INDEX IF NOT EXISTS swaps_session ON swaps(session,active)')
})

export function openSession() {
  const id = randomUUID()
  db.prepare('INSERT INTO accounts (id,seed) VALUES (?,?)').run(id, randomBytes(32))
  return id
}

export function user(id: string) {
  return db.prepare('SELECT * FROM accounts WHERE id=?').get(id) as Account | undefined
}

export function pending(id: string) {
  return db
    .prepare("SELECT * FROM orders WHERE session=? AND state IN ('sending','submitted')")
    .get(id) as SavedOrder | undefined
}

// Pending legs are already debited by reserve(). Count only future, unsubmitted legs.
export function scheduled(grantId: string) {
  const row = db
    .prepare(
      `SELECT coalesce(sum(
    (coalesce(json_extract(data,'$.plan.amount'),${INPUT})+CAST(json_extract(data,'$.fee') AS INTEGER))
    * (coalesce(json_extract(data,'$.plan.cycles'),1)-coalesce(json_array_length(data,'$.fills'),0)
      - (json_extract(data,'$.state') IN ('sending','confirming')))
    ),0) AS total FROM swaps WHERE active=1 AND json_extract(data,'$.budgetId')=?`,
    )
    .get(grantId)!
  return Number(row.total)
}

export function budget(id: string): Budget | undefined {
  const row = db
    .prepare(
      `SELECT b.*, o.buyer AS owner, o.delegate, o.merchant FROM budgets b
    JOIN orders o ON b.id=o.id WHERE o.session=? AND b.live=1 AND o.state='paid'`,
    )
    .get(id)
  if (!row) return
  return {
    ...JSON.parse(row.policy as string),
    id: row.id,
    owner: row.owner,
    delegate: row.delegate,
    merchant: row.merchant,
    remaining: row.remaining,
    scheduled: scheduled(row.id as string),
    expires: row.expires,
    expired: Number(row.expires) <= Date.now(),
    paused: !!row.paused,
  }
}

export function approvalAmount(orderId: string) {
  const row = db.prepare('SELECT policy FROM budgets WHERE id=?').get(orderId)
  if (!row) throw new Error('No settings recorded for this approval.')
  return BigInt(JSON.parse(row.policy as string).amount)
}

// Only call from the same transaction that accepts a verified receipt.
export function recordExecution(
  session: string,
  execution: Omit<Execution, 'time' | 'sequence' | 'remaining'>,
  grantId?: string,
) {
  const grant = budget(session)
  const remaining = grantId && grant?.id === grantId ? grant.remaining : undefined
  const { signature, amount, fee, ...rest } = execution
  db.prepare('INSERT INTO executions(session,signature,amount,fee,details) VALUES(?,?,?,?,?)').run(
    session,
    signature,
    amount,
    fee,
    JSON.stringify({ ...rest, time: Date.now(), remaining }),
  )
}

export function agentActivity(id: string): AgentActivity {
  const totals = db
    .prepare(
      'SELECT coalesce(sum(amount+fee),0) AS spent,coalesce(sum(fee),0) AS fees FROM executions WHERE session=?',
    )
    .get(id)!
  const rows = db
    .prepare(
      'SELECT sequence,signature,amount,fee,details FROM executions WHERE session=? ORDER BY sequence DESC LIMIT 50',
    )
    .all(id)
  const order = pending(id)
  return {
    spent: Number(totals.spent),
    fees: Number(totals.fees),
    receipts: rows.map(({ details, ...row }) => ({ ...row, ...JSON.parse(details as string) })),
    pending:
      order &&
      { buy: 'Credit purchase', approve: 'Budget approval', revoke: 'Budget revocation' }[
        order.action
      ],
  }
}

export function creditFee(id: string) {
  const row = db.prepare('SELECT fee,receiver FROM credit_fees WHERE id=?').get(id)
  if (row)
    return { price: CREDIT_PRICE, fee: BigInt(row.fee as number), receiver: row.receiver as string }
}

export function dashboard(id: string): Dashboard {
  const row = user(id)!
  const grant = budget(id)
  const history =
    'SELECT label, delta, time, signature FROM activity WHERE session=? ORDER BY rowid DESC LIMIT 25'
  return {
    activity: agentActivity(id),
    budget: grant,
    balance: row.balance,
    entries: db.prepare(history).all(id) as Entry[],
    owner: row.owner,
    merchant: process.env.NEXT_PUBLIC_MERCHANT_ADDRESS || row.merchant || '',
    active: Boolean(row.active && grant && !grant.paused && grant.expires > Date.now()),
    pending: Boolean(pending(id)),
    error: row.error,
  }
}

function record(id: string, label: string, delta: number, signature: string | null = null) {
  db.prepare('INSERT INTO activity VALUES (?,?,?,?,?)').run(id, label, delta, Date.now(), signature)
  db.prepare('UPDATE accounts SET balance=balance+? WHERE id=?').run(delta, id)
}

// Debit only completed lookups. Concurrent requests cannot overdraw or replay a charge.
export function chargeTool(id: string, request: string, label: string, cost: number) {
  atomic(() => {
    if (!Number.isSafeInteger(cost) || cost < 1 || (user(id)?.balance ?? 0) < cost)
      throw new Error('Insufficient credits. Open Credits to refill.')
    const result = db.prepare('INSERT OR IGNORE INTO tool_usage VALUES (?,?)').run(id, request)
    if (!result.changes) throw new Error('Already processed. No new charge.')
    record(id, label, -cost)
  })
}

export function spendCredit(id: string, label = 'API request') {
  atomic(() => {
    if (!user(id)?.balance) throw new Error('You’re out of credits. Buy a pack to continue.')
    record(id, label, -1)
  })
}

export function createOrder(
  id: string,
  order: Order,
  automated = false,
  policy?: Policy,
  manual = false,
) {
  const insertOrder = () => {
    const current = user(id)!
    if (pending(id)) throw new Error('A payment is already pending.')
    if (
      automated &&
      ((!manual && !current.active) ||
        (!manual && current.balance > REFILL_THRESHOLD) ||
        current.owner !== order.buyer ||
        current.merchant !== order.merchant)
    )
      throw new Error('Auto-refill conditions changed.')
    const insert = db.prepare(`
      INSERT INTO orders (id, session, action, buyer, merchant, delegate, automated, created, state)
      VALUES ($id, $session, $action, $buyer, $merchant, $delegate, $automated, $created, $state)
    `)
    insert.run({
      id: order.id,
      buyer: order.buyer,
      merchant: order.merchant,
      delegate: order.delegate,
      action: order.action,
      session: id,
      automated: Number(automated),
      created: Date.now(),
      state: automated ? 'sending' : 'draft',
    })
    if (order.action === 'approve') {
      if (!policy) throw new Error('Choose an agent budget first.')
      db.prepare('INSERT INTO budgets(id,policy,remaining) VALUES(?,?,?)').run(
        order.id,
        JSON.stringify(policy),
        policy.amount,
      )
    }
    if (order.action !== 'buy') {
      db.prepare(
        "UPDATE orders SET state='cancelled' WHERE session=? AND action!='buy' AND state='draft' AND id!=?",
      ).run(id, order.id)
    }
  }
  if (db.isTransaction) insertOrder()
  else atomic(insertOrder)
}

export function attachReceipt(id: string, orderId: string, signature: string) {
  const row = db.prepare('SELECT * FROM orders WHERE id=? AND session=?').get(orderId, id) as
    SavedOrder | undefined
  if (!row || row.automated) throw new Error('Unknown wallet order.')
  if (row.signature === signature) return
  if (row.state !== 'draft' || Date.now() - row.created > 900_000) throw new Error('Order expired.')
  db.prepare("UPDATE orders SET state='submitted', signature=? WHERE id=?").run(signature, orderId)
  if (row.action !== 'buy') pause(id)
}

export function saveTask(order: Order, task: string) {
  db.prepare("UPDATE orders SET state='submitted', task=? WHERE id=?").run(task, order.id)
}

export function pause(id: string, error: string | null = null) {
  db.prepare(
    'UPDATE budgets SET paused=1 WHERE live=1 AND id IN (SELECT id FROM orders WHERE session=?)',
  ).run(id)
  db.prepare('UPDATE accounts SET active=0, error=? WHERE id=?').run(error, id)
}

export function failOrder(order: SavedOrder, error: string) {
  atomic(() => {
    const result = db
      .prepare("UPDATE orders SET state='failed' WHERE id=? AND state IN ('sending','submitted')")
      .run(order.id)
    if (result.changes) pause(order.session, error)
  })
}

export function settle(order: SavedOrder, signature: string) {
  atomic(() => {
    const result = db
      .prepare("UPDATE orders SET state='paid',signature=? WHERE id=? AND state='submitted'")
      .run(signature, order.id)
    if (!result.changes) return
    const id = order.session
    if (order.action === 'buy') {
      const debit = db
        .prepare('SELECT purpose,budget FROM budget_debits WHERE request=?')
        .get(order.id)
      const label = debit?.purpose === 'auto' ? 'Automatic refill' : 'Credit pack'
      record(id, label, CREDITS_PER_PACK, signature)
      recordExecution(
        id,
        {
          signature,
          label,
          amount: Number(CREDIT_PRICE),
          fee: Number(creditFee(order.id)?.fee ?? 0n),
        },
        debit?.budget as string | undefined,
      )
    } else {
      const enable = order.action === 'approve'
      db.prepare(
        'UPDATE budgets SET live=0 WHERE id IN (SELECT id FROM orders WHERE session=?)',
      ).run(id)
      if (enable) {
        const result = db
          .prepare(
            "UPDATE budgets SET live=1, expires=?+json_extract(policy,'$.hours')*3600000 WHERE id=?",
          )
          .run(order.created, order.id)
        if (!result.changes) throw new Error('Approval settings unavailable.')
      }
      db.prepare('UPDATE accounts SET owner=?, merchant=?, active=? WHERE id=?').run(
        enable ? order.buyer : null,
        enable && order.merchant !== order.buyer ? order.merchant : null,
        Number(enable && budget(id)?.auto),
        id,
      )
      const label = enable ? 'Agent budget enabled' : 'Allowance revoked'
      record(id, label, 0, signature)
      recordExecution(id, { signature, label, amount: 0, fee: 0 }, enable ? order.id : undefined)
    }
    db.prepare('UPDATE accounts SET error=NULL WHERE id=?').run(id)
  })
}

export function jobs() {
  return db
    .prepare(
      `SELECT id FROM accounts WHERE active=1 AND balance <= ?
    UNION SELECT session AS id FROM orders WHERE state IN ('submitted','sending')`,
    )
    .all(REFILL_THRESHOLD) as { id: string }[]
}
