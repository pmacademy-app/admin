/**
 * What the learner site does with the same rows, as its live code does it: every write after a
 * claim needs the row to be `processing` still, and the last write of a broadcast batch does not
 * look at the status it replaces.
 */
import type { CommsDb, Row } from './comms-db-fake'

/** More ids than this in one request and the learner site fails the broadcast. */
const TOO_MANY_IDS = 400

const now = () => new Date().toISOString()
const queueOf = (db: CommsDb) => (db.tables.email_queue ??= [])

/** Takes the waiting emails, as the first half of a queue run. */
export function claimQueue(db: CommsDb): Row[] {
  const claimed = queueOf(db).filter((row) => row.status === 'pending' || row.status === 'retrying')
  for (const row of claimed) row.status = 'processing'
  return claimed
}

/** Sends the first `sent` emails and puts the rest back for later, as the second half does. */
export function finishQueue(claimed: Row[], sent: number): void {
  claimed.forEach((row, index) => {
    if (row.status === 'processing') row.status = index < sent ? 'delivered' : 'retrying'
  })
}

/** One tick of the broadcast job: claims due and `sending` broadcasts, and answers what is left to do. */
export function startBroadcastTick(db: CommsDb) {
  const due = db.tables.email_broadcasts.filter(
    (row) => row.status === 'sending' || (row.status === 'scheduled' && Date.parse(String(row.scheduled_at)) <= Date.now())
  )
  const batches = due.map((row) => {
    const { userIds = [] } = row.recipient_filters as { userIds?: string[] }
    const index = Number(row.last_batch_index) + 1
    Object.assign(row, { status: 'sending', last_batch_index: index, started_at: row.started_at ?? now(), updated_at: now() })
    const has = new Set(queueOf(db).flatMap((item) => (item.broadcast_id === row.id ? [item.user_id] : [])))
    const everyone = userIds.length > 0 ? userIds : db.tables.users.map((user) => user.id as string)
    return { row, index, people: everyone.filter((id) => !has.has(id)) }
  })

  return {
    /** Adds the emails and writes the result, whatever happened to the broadcast in the meantime. */
    async finish({ batchSize = 100 } = {}): Promise<void> {
      for (const { row, index, people } of batches) {
        if (people.length > TOO_MANY_IDS) {
          Object.assign(row, { status: 'failed', updated_at: now() })
          continue
        }
        const batch = people.slice(0, batchSize).filter((id) => db.tables.users.some((user) => user.id === id))
        for (const userId of batch) {
          await db.from('email_queue').insert({ broadcast_id: row.id, user_id: userId, status: 'pending' })
        }
        const status = people.length <= batchSize ? 'completed' : 'sending'
        Object.assign(row, { status, last_batch_index: index, updated_at: now() })
      }
    },
  }
}
