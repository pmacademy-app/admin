import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveRange } from '@/lib/admin/dashboard-aggregation'
import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'

const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))

const { applyUserFilters, countMatchingUsers, queryUserIds, resolveFilteredUserIds, sampleMatchingUsers } =
  await import('@/lib/admin/user-filter-query')

let db: CommsDb

function people(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    id: uuid(i + 1),
    email: `person${i + 1}@example.com`,
    name: `Person ${i + 1}`,
    is_admin: false,
    level: 1,
    created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
  }))
}

beforeEach(() => {
  db = new CommsDb({
    users: people(1500),
    email_suppressions: [],
    user_notification_preferences: [],
    xp_events: [],
  })
  state.db = db
})

describe('audience size', () => {
  it('returns every matching person, past the old 200 limit and the 1,000 row cap', async () => {
    const { userIds, total } = await queryUserIds({})
    expect(total).toBe(1500)
    expect(new Set(userIds).size).toBe(1500)
    expect(await countMatchingUsers({})).toBe(1500)
  })

  it('finds an unsubscribed address that sits past the first 1,000 rows', async () => {
    db.tables.email_suppressions = [
      ...Array.from({ length: 1200 }, (_, i) => ({ id: uuid(5000 + i), email: `gone${i}@example.com` })),
      { id: uuid(9999), email: 'Person1400@Example.com ' },
    ]
    const { userIds } = await queryUserIds({})
    expect(userIds).toHaveLength(1499)
    expect(userIds).not.toContain(uuid(1400))
  })

  it('counts activity recorded past the first 1,000 events', async () => {
    const created_at = new Date().toISOString()
    db.tables.xp_events = Array.from({ length: 1300 }, (_, i) => ({
      id: uuid(20_000 + i),
      user_id: uuid(i < 1299 ? 1 : 2),
      created_at,
    }))
    const { userIds } = await queryUserIds({ activeLastDays: 7 })
    expect([...userIds].sort()).toEqual([uuid(1), uuid(2)])
  })

  it('pages with stable totals', async () => {
    const first = await applyUserFilters({}, { page: 1, pageSize: 500 })
    const third = await applyUserFilters({}, { page: 3, pageSize: 500 })
    expect(first.userIds).toHaveLength(500)
    expect(third).toMatchObject({ total: 1500, totalPages: 3 })
    expect(first.userIds.some((id) => third.userIds.includes(id))).toBe(false)
  })
})

describe('a failed read is never an empty answer', () => {
  it.each([
    ['email_suppressions', {}],
    ['users', {}],
    ['xp_events', { activeLastDays: 7 }],
    ['user_lesson_progress', { progress: 'none' as const }],
    ['badges', { progress: 'completed' as const }],
    ['user_notification_preferences', { marketingEmailOptIn: true }],
    ['email_queue', { excludeIfReceivedTemplate: 'auth.welcome' }],
  ])('throws when %s cannot be read', async (table, filters) => {
    db.fail(table)
    await expect(queryUserIds(filters)).rejects.toThrow(`${table} is unavailable`)
  })

  it('throws when the verified list cannot be read', async () => {
    db.authFails = true
    await expect(queryUserIds({ verification: 'unverified' })).rejects.toThrow('auth is unavailable')
  })

  it('refuses a date that does not exist instead of ignoring the filter', async () => {
    await expect(queryUserIds({ joinedFrom: '2026-02-31' })).rejects.toThrow('joinedFrom')
    await expect(resolveFilteredUserIds({ activeFrom: 'soon' })).rejects.toThrow('activeFrom')
  })

  it('reads a joined date as a day in India, like the dashboard', async () => {
    // 23 Dec 2026, 12:30 AM in India is still 22 December in UTC.
    db.tables.users = people(2).map((person, i) => ({ ...person, created_at: i === 0 ? '2026-12-22T19:00:00.000Z' : '2026-12-22T18:00:00.000Z' }))
    const { userIds } = await queryUserIds({ joinedFrom: '2026-12-23', joinedTo: '2026-12-23' })
    expect(userIds).toEqual([uuid(1)])
  })
})

describe('who is left out', () => {
  beforeEach(() => {
    db.tables.users = people(4)
    db.tables.email_suppressions = [{ id: uuid(100), email: 'person1@example.com' }]
    db.tables.user_notification_preferences = [
      { user_id: uuid(2), all_notifications: true, all_email: false, learning_email: true, product_updates_email: true, marketing_email: true },
      { user_id: uuid(3), all_notifications: true, all_email: true, learning_email: true, product_updates_email: false, marketing_email: false },
      { user_id: uuid(4), all_notifications: true, all_email: true, learning_email: true, product_updates_email: true, marketing_email: false },
    ]
  })

  it('leaves out suppressed people unless includeSuppressed is set', async () => {
    expect((await queryUserIds({})).userIds).not.toContain(uuid(1))
    const { ids } = await resolveFilteredUserIds({}, undefined, { includeSuppressed: true })
    expect(ids).toBeNull()
    expect((await queryUserIds({}, undefined, { includeSuppressed: true })).total).toBe(4)
  })

  it('leaves out people who turned off email or product updates when asked to', async () => {
    const { userIds } = await queryUserIds({}, undefined, { respectEmailOptOut: true })
    expect(userIds).toEqual([uuid(4)])
  })

  it('never widens an empty list of people to everyone', async () => {
    expect((await queryUserIds({ userIds: [] })).total).toBe(0)
  })
})

describe('sample', () => {
  it('returns the newest people first, with their details', async () => {
    const sample = await sampleMatchingUsers({}, 150)
    expect(sample).toHaveLength(150)
    expect(sample[0]).toMatchObject({ id: uuid(1500), email: 'person1500@example.com' })
    expect(sample[149].id).toBe(uuid(1351))
  })
})

describe('the last N days', () => {
  afterEach(() => vi.useRealTimers())

  it('are the same whole days as on the dashboard, and active and inactive never overlap', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T04:51:00+05:30') })
    const start = resolveRange('30d').start.getTime()
    const event = (n: number, at: number) => ({ id: uuid(30_000 + n), user_id: uuid(n), created_at: new Date(at).toISOString() })
    db.tables.xp_events = [event(1, start), event(2, start - 1)]

    expect([...(await queryUserIds({ activeLastDays: 30 })).userIds]).toEqual([uuid(1)])
    expect([...(await queryUserIds({ activity: 'active' })).userIds]).toEqual([uuid(1)])
    expect([...(await queryUserIds({ inactiveLastDays: 30 })).userIds]).toEqual([uuid(2)])
  })
})
