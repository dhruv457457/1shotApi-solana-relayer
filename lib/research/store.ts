import { db } from '../database'
import type { Research } from './catalog'

db.exec(`CREATE TABLE IF NOT EXISTS research_runs (
  id TEXT PRIMARY KEY, session TEXT NOT NULL, seed BLOB NOT NULL,
  question TEXT NOT NULL, revision INTEGER DEFAULT 0, active INTEGER DEFAULT 0, data TEXT NOT NULL
)`)

export type RecordRow = {
  session: string
  question: string
  seed: Uint8Array
  revision: number
  run: Research
}

export function insert(session: string, question: string, run: Research, seed: Uint8Array) {
  db.prepare('INSERT INTO research_runs(id,session,seed,question,data) VALUES(?,?,?,?,?)').run(
    run.id,
    session,
    seed,
    question,
    JSON.stringify(run),
  )
}

export function load(session: string, id?: string): RecordRow | undefined {
  const row = db
    .prepare(
      'SELECT * FROM research_runs WHERE session=? AND (? IS NULL OR id=?) ORDER BY rowid DESC LIMIT 1',
    )
    .get(session, id ?? null, id ?? null)
  if (!row) return
  return {
    session,
    question: row.question as string,
    seed: row.seed as Uint8Array,
    revision: row.revision as number,
    run: JSON.parse(row.data as string),
  }
}

// Compare revisions before sending. Only one worker can reserve a payment.
export function save(row: RecordRow) {
  const { run, session, revision } = row
  const active = ['approving', 'working', 'sending', 'confirming', 'revoking'].includes(run.state)
  const result = db
    .prepare(
      'UPDATE research_runs SET data=?,active=?,revision=revision+1 WHERE id=? AND session=? AND revision=?',
    )
    .run(JSON.stringify(run), Number(active), run.id, session, revision)
  if (!result.changes) throw new Error('Run updated. Refresh to see its latest state.')
  row.revision++
}

export function activeRuns() {
  return db.prepare('SELECT id,session FROM research_runs WHERE active=1').all() as {
    id: string
    session: string
  }[]
}

export function lastGrant(session: string) {
  return db
    .prepare(
      `SELECT id FROM research_runs WHERE session=? AND (json_extract(data,'$.approval') IS NOT NULL OR active=1)
    AND json_extract(data,'$.state') != 'revoked' ORDER BY rowid DESC LIMIT 1`,
    )
    .get(session)?.id as string | undefined
}
