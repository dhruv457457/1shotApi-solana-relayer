import { atomic, db } from '../database'
import { active, type Swap } from './state'

export type Row = { session: string; swap: Swap; seed: Uint8Array | null; revision: number }

export function read(session: string, id?: string): Row | undefined {
  const row =
    id === undefined
      ? db.prepare('SELECT * FROM swaps WHERE session=? ORDER BY rowid DESC LIMIT 1').get(session)
      : db.prepare('SELECT * FROM swaps WHERE session=? AND id=?').get(session, id)
  if (row)
    return {
      session,
      swap: JSON.parse(row.data as string),
      seed: row.seed as Uint8Array | null,
      revision: row.revision as number,
    }
}

export function snapshot(session: string) {
  const rows = db
    .prepare('SELECT data FROM swaps WHERE session=? AND active=1 ORDER BY rowid')
    .all(session)
  return {
    latest: read(session)?.swap ?? null,
    stopped: db
      .prepare(
        "SELECT id FROM swaps WHERE session=? AND active=0 AND json_extract(data,'$.state')='stopped' ORDER BY rowid DESC LIMIT 20",
      )
      .all(session)
      .map((row) => row.id),
    failures: db
      .prepare(
        `SELECT id,json_extract(data,'$.error') AS error FROM swaps
      WHERE session=? AND active=0 AND json_extract(data,'$.state')='failed'
      ORDER BY rowid DESC LIMIT 3`,
      )
      .all(session),
    strategies: rows.map((row) => JSON.parse(row.data as string) as Swap),
  }
}

export function start(session: string, swap: Swap, seed: Uint8Array | null) {
  atomic(() => {
    const unfinished = db
      .prepare(
        `SELECT data FROM swaps WHERE session=? AND
    (active=1 OR json_extract(data,'$.state') IN ('signing','failed','stopped'))`,
      )
      .all(session)
    for (const row of unfinished) {
      const other = JSON.parse(row.data as string) as Swap
      if (other.mode === 'autonomous' && !other.budgetId)
        throw new Error('Finish or revoke the one-off delegation before starting another strategy.')
      if (swap.mode === 'autonomous' && !swap.budgetId && active(other.state))
        throw new Error('Use a shared agent budget for simultaneous strategies.')
    }
    // Only the newest unsigned preview can be approved. Active plans are independent.
    db.prepare("DELETE FROM swaps WHERE session=? AND json_extract(data,'$.state')='review'").run(
      session,
    )
    db.prepare('INSERT INTO swaps(session,id,data,seed) VALUES(?,?,?,?)').run(
      session,
      swap.id,
      JSON.stringify(swap),
      seed,
    )
  })
}

export function save(row: Row) {
  const { session, swap, revision } = row
  const more = (swap.fills?.length ?? 0) + 1 < (swap.plan.cycles ?? 1)
  const pending = more && ['sending', 'confirming'].includes(swap.state)
  if (!pending && !['review', 'signing', 'checking', 'watching'].includes(swap.state))
    row.seed = null
  const result = db
    .prepare(
      'UPDATE swaps SET data=?,seed=?,active=?,revision=revision+1 WHERE session=? AND id=? AND revision=?',
    )
    .run(JSON.stringify(swap), row.seed, Number(active(swap.state)), session, swap.id, revision)
  if (!result.changes) throw new Error('Swap updated in another tab. Refresh to continue.')
  row.revision++
}

export function jobs() {
  return db.prepare('SELECT session,id FROM swaps WHERE active=1 ORDER BY rowid').all() as {
    session: string
    id: string
  }[]
}
