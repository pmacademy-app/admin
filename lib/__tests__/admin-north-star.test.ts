import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { loadNorthStar } = await import('@/lib/admin/north-star-service')

/** Wednesday 10:00 UTC. The week started on Monday 21 December. */
const NOW = new Date('2026-12-23T10:00:00Z')

let nextId = 0
const event = (user_id: string | null, occurred_at: string, properties: unknown = { score: 80 }, event_name = 'lesson_completed'): FakeRow => ({
  id: `e${String(nextId++).padStart(5, '0')}`,
  user_id,
  event_name,
  occurred_at,
  properties,
})

const seed = (rows: FakeRow[]) => {
  db = new CappedDb({ product_events: rows })
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  seed([])
})
afterEach(() => vi.useRealTimers())

describe('the north star tile', () => {
  it('compares the week so far with the same stretch of last week', async () => {
    seed([
      event('a', '2026-12-21T00:00:00Z'),
      event('b', '2026-12-23T09:59:00Z'),
      event('a', '2026-12-14T08:00:00Z'),
      event('c', '2026-12-16T09:59:00Z'),
      // Later last week than the week has run so far.
      event('d', '2026-12-16T10:01:00Z'),
      event('e', '2026-12-20T20:00:00Z'),
    ])

    expect(await loadNorthStar(NOW)).toEqual({
      thisWeekStart: '2026-12-21',
      lastWeekStart: '2026-12-14',
      thisWeek: 2,
      lastWeekToDate: 2,
      delta: 0,
      trendPct: 0,
      failed: false,
    })
  })

  it('counts a person once, for a lesson scored 70 or more or a submitted capstone', async () => {
    seed([
      event('a', '2026-12-22T08:00:00Z', { score: 70 }),
      event('a', '2026-12-22T09:00:00Z', { score: 95 }),
      event('b', '2026-12-22T08:00:00Z', { score: 69 }),
      event('c', '2026-12-22T08:00:00Z', { score: '90' }),
      event('d', '2026-12-22T08:00:00Z', {}, 'capstone_submitted'),
      event('e', '2026-12-22T08:00:00Z', { score: 90 }, 'quiz_completed'),
      event(null, '2026-12-22T08:00:00Z', { score: 90 }),
    ])

    const result = await loadNorthStar(NOW)
    expect(result.thisWeek).toBe(2)
    expect(result.trendPct).toBeNull()
  })

  it('counts past the 1,000 row limit of one read', async () => {
    seed(Array.from({ length: 1_400 }, (_, i) => event(`u${i}`, '2026-12-22T08:00:00Z')))
    expect((await loadNorthStar(NOW)).thisWeek).toBe(1_400)
  })

  it('says it failed when the events cannot be read', async () => {
    db.failing.set('product_events', { message: 'timeout' })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await loadNorthStar(NOW)).failed).toBe(true)
  })
})
