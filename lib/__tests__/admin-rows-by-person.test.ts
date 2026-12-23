import { describe, expect, it } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { fetchRowsByPerson } from '@/lib/admin/rows-by-person'

const FROM = '2026-12-01T00:00:00Z'
const TO = '2026-12-20T00:00:00Z'

let nextId = 0
const xp = (user_id: string | null, xp_amount: number, created_at = '2026-12-10T06:00:00Z'): FakeRow => ({
  id: `x${String(nextId++).padStart(6, '0')}`,
  user_id,
  xp_amount,
  created_at,
})
const people = (count: number): FakeRow[] => Array.from({ length: count }, (_, i) => ({ id: `u${String(i).padStart(5, '0')}` }))

const readXp = (db: CappedDb) =>
  fetchRowsByPerson<{ xp_amount: number }>(db, {
    table: 'xp_events',
    columns: ['xp_amount'],
    where: (rows, column) => rows.gte(column('created_at'), FROM).lte(column('created_at'), TO),
  })
const sum = (rows: Array<{ xp_amount: number }>) => rows.reduce((total, row) => total + row.xp_amount, 0)

describe('fetchRowsByPerson', () => {
  it('returns every matching row with its person, in far fewer requests than pages of rows', async () => {
    const users = people(1_100)
    const db = new CappedDb({ users, xp_events: users.flatMap((user) => [xp(user.id as string, 1), xp(user.id as string, 2), xp(user.id as string, 50, '2026-11-01T06:00:00Z')]) })
    const rows = await readXp(db)
    expect(rows).toHaveLength(2_200)
    expect(sum(rows)).toBe(3_300)
    expect(new Set(rows.map((row) => row.user_id)).size).toBe(1_100)
    expect(db.queries.length).toBeLessThanOrEqual(4)
  })

  it('reads everything of a person whose list was cut at 1,000 rows', async () => {
    const db = new CappedDb({ users: people(2), xp_events: [xp('u00000', 5), ...Array.from({ length: 2_300 }, () => xp('u00001', 1))] })
    const rows = await readXp(db)
    expect(rows).toHaveLength(2_301)
    expect(sum(rows)).toBe(2_305)
  })

  it('keeps rows that belong to nobody', async () => {
    const db = new CappedDb({ users: people(1), xp_events: [xp('u00000', 5), xp(null, 7), xp(null, 9, '2026-11-01T06:00:00Z')] })
    expect((await readXp(db)).map((row) => [row.user_id, row.xp_amount])).toEqual([['u00000', 5], [null, 7]])
  })

  it('does not look for rows without a person where the table cannot have them', async () => {
    const db = new CappedDb({ users: people(1), user_lesson_progress: [{ user_id: 'u00000', lesson_id: 'l1', status: 'completed' }] })
    const rows = await fetchRowsByPerson<{ lesson_id: string }>(db, {
      table: 'user_lesson_progress',
      columns: ['lesson_id'],
      where: (progress, column) => progress.eq(column('status'), 'completed'),
    })
    expect(rows).toMatchObject([{ user_id: 'u00000', lesson_id: 'l1' }])
    expect(db.queries).toHaveLength(1)
  })

  it('throws when the rows cannot be read', async () => {
    const db = new CappedDb({ users: people(1), xp_events: [] })
    db.failing.set('xp_events', { message: 'timeout' })
    await expect(readXp(db)).rejects.toThrow('timeout')
  })
})
