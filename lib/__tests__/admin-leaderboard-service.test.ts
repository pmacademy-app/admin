import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { installDataCacheFake } from './helpers/data-cache-fake'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { LeaderboardAdminService } = await import('@/lib/admin/leaderboard-admin-service')
const { calculateRankings } = await import('@/lib/leaderboard')
const { invalidateLeaderboardCache } = await import('@/lib/leaderboard-db')

/** Wednesday, so the learner site's week started on Monday 21 December (UTC). */
const NOW = new Date('2026-12-23T10:00:00.000Z')
const WEEK_START = '2026-12-21'

const learner = (n: number, extra: FakeRow = {}): FakeRow => ({
  id: `user-${String(n).padStart(5, '0')}`,
  username: `learner${n}`,
  name: `Learner ${n}`,
  email: `learner${n}@example.test`,
  avatar_url: null,
  total_xp: 500,
  current_streak: 0,
  level: 2,
  ...extra,
})
const xp = (n: number, user: string | null, amount: number, at: string): FakeRow => ({
  id: `xp-${String(n).padStart(6, '0')}`,
  user_id: user,
  xp_amount: amount,
  created_at: at,
})
const lesson = (user: string, id: string, at: string): FakeRow => ({
  user_id: user,
  lesson_id: id,
  status: 'completed',
  completed_at: at,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = new CappedDb({
    users: [learner(1), learner(2), learner(3), learner(4, { total_xp: 0 })],
    user_leaderboard_settings: [],
    user_lesson_progress: [],
    xp_events: [],
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('admin leaderboard', () => {
  it('adds up the XP each learner earned since Monday', async () => {
    db.tables.xp_events = [
      xp(1, 'user-00001', 40, '2026-12-21T00:00:00.000Z'),
      xp(2, 'user-00001', 25, '2026-12-22T09:00:00.000Z'),
      xp(3, 'user-00002', 10, '2026-12-22T09:00:00.000Z'),
      xp(4, 'user-00002', 900, '2026-12-20T23:59:59.000Z'),
      xp(5, null, 70, '2026-12-22T09:00:00.000Z'),
    ]
    const data = await LeaderboardAdminService.getLeaderboardData()

    expect(data).toMatchObject({ failed: false, weekStart: WEEK_START, totalLearners: 3, totalWeeklyXp: 75, activeLearners: 2 })
    expect(data.entries.map((e) => [e.userId, e.xpEarned])).toEqual([
      ['user-00001', 65],
      ['user-00002', 10],
      ['user-00003', 0],
    ])
  })

  it('ends a past week after seven days', async () => {
    db.tables.xp_events = [
      xp(1, 'user-00001', 900, '2026-12-06T23:59:59.999Z'),
      xp(2, 'user-00001', 40, '2026-12-07T00:00:00.000Z'),
      xp(3, 'user-00001', 5, '2026-12-13T23:59:59.999Z'),
      xp(4, 'user-00001', 300, '2026-12-14T00:00:00.000Z'),
      xp(5, 'user-00002', 700, '2026-12-22T09:00:00.000Z'),
    ]
    db.tables.user_lesson_progress = [
      lesson('user-00001', 'les_a', '2026-12-13T20:00:00.000Z'),
      lesson('user-00001', 'les_b', '2026-12-14T00:00:00.000Z'),
      lesson('user-00002', 'les_a', '2026-12-22T09:00:00.000Z'),
    ]
    const data = await LeaderboardAdminService.getLeaderboardData({ weekStart: '2026-12-07' })

    expect(data).toMatchObject({ failed: false, weekStart: '2026-12-07', totalWeeklyXp: 45, activeLearners: 1 })
    expect(data.entries.find((e) => e.userId === 'user-00001')).toMatchObject({ xpEarned: 45, lessonsCompleted: 1, daysStudied: 1 })
    expect(data.entries.find((e) => e.userId === 'user-00002')).toMatchObject({ xpEarned: 0, lessonsCompleted: 0 })
  })

  it('reads every learner and every event when there are more than 1,000 of each', async () => {
    db.tables.users = Array.from({ length: 1300 }, (_, i) => learner(i + 1))
    db.tables.xp_events = Array.from({ length: 2600 }, (_, i) =>
      xp(i, `user-${String((i % 1300) + 1).padStart(5, '0')}`, 5, '2026-12-22T09:00:00.000Z')
    )
    const data = await LeaderboardAdminService.getLeaderboardData()

    expect(data).toMatchObject({ failed: false, totalLearners: 1300, totalWeeklyXp: 13_000, total: 1300, totalPages: 26 })
    expect(data.entries).toHaveLength(50)
    expect(new Set(data.entries.map((e) => e.xpEarned))).toEqual(new Set([10]))
  })

  it('walks the pages without repeating or skipping anyone', async () => {
    db.tables.users = Array.from({ length: 130 }, (_, i) => learner(i + 1))
    const seen: string[] = []
    for (const page of [1, 2, 3]) {
      const data = await LeaderboardAdminService.getLeaderboardData({ page })
      expect(data).toMatchObject({ page, pageSize: 50, totalPages: 3 })
      seen.push(...data.entries.map((e) => e.userId))
    }
    expect(seen).toHaveLength(130)
    expect(new Set(seen).size).toBe(130)
  })

  it('gives visible learners the rank the learner site shows, and hidden learners no rank', async () => {
    db.tables.user_leaderboard_settings = [{ user_id: 'user-00001', is_opted_in: false }]
    db.tables.user_lesson_progress = [
      lesson('user-00001', 'les_a', '2026-12-21T08:00:00.000Z'),
      lesson('user-00001', 'les_b', '2026-12-22T08:00:00.000Z'),
      lesson('user-00003', 'les_a', '2026-12-22T08:00:00.000Z'),
    ]
    const data = await LeaderboardAdminService.getLeaderboardData()

    expect(data.entries.map((e) => [e.userId, e.rank, e.isOptedIn])).toEqual([
      ['user-00001', null, false],
      ['user-00003', 1, true],
      ['user-00002', 2, true],
    ])
    expect(data.optedInLearners).toBe(2)

    const learnerSite = calculateRankings(
      data.entries.filter((e) => e.isOptedIn).map((e) => ({ ...e, rank: undefined }))
    ).map((e) => [e.userId, e.rank])
    expect(learnerSite).toEqual([
      ['user-00003', 1],
      ['user-00002', 2],
    ])
  })

  it('searches and filters the whole board, keeping each rank', async () => {
    db.tables.users = Array.from({ length: 120 }, (_, i) =>
      learner(i + 1, { current_streak: 200 - i, total_xp: i === 99 ? 12_000 : 500 })
    )
    const byEmail = await LeaderboardAdminService.getLeaderboardData({ search: ' LEARNER100@example ' })
    expect(byEmail.entries.map((e) => [e.userId, e.rank])).toEqual([['user-00100', 100]])
    expect(byEmail).toMatchObject({ total: 1, totalPages: 1, totalLearners: 120 })

    const elite = await LeaderboardAdminService.getLeaderboardData({ tier: 'elite' })
    expect(elite.entries.map((e) => e.userId)).toEqual(['user-00100'])
  })

  it('flags impossible weeks and can list only those', async () => {
    db.tables.xp_events = [xp(1, 'user-00002', 3500, '2026-12-22T09:00:00.000Z')]
    const data = await LeaderboardAdminService.getLeaderboardData({ anomaliesOnly: true })
    expect(data.anomalyCount).toBe(1)
    expect(data.entries.map((e) => e.userId)).toEqual(['user-00002'])
  })

  it.each(['users', 'user_leaderboard_settings', 'user_lesson_progress', 'xp_events'])(
    'says it failed, not that the week was quiet, when %s cannot be read',
    async (table) => {
      db.failing.set(table, { message: 'boom' })
      const data = await LeaderboardAdminService.getLeaderboardData()
      expect(data).toMatchObject({ failed: true, entries: [], weekStart: WEEK_START })
    }
  )
})

describe('the cached ranking of a week', () => {
  beforeEach(() => {
    db.tables.users = Array.from({ length: 120 }, (_, i) => learner(i + 1, { current_streak: 200 - i }))
  })

  it('answers a search, a filter and another page without reading the board again', async () => {
    await installDataCacheFake()
    const first = await LeaderboardAdminService.getLeaderboardData()
    const reads = db.queries.length

    const last = await LeaderboardAdminService.getLeaderboardData({ page: 3 })
    expect(last.entries).toHaveLength(20)
    expect(last).toMatchObject({ page: 3, totalPages: 3, totalLearners: first.totalLearners })
    const found = await LeaderboardAdminService.getLeaderboardData({ search: 'learner100@example', tier: 'all' })
    expect(found.entries.map((e) => [e.userId, e.rank])).toEqual([['user-00100', 100]])
    expect(db.queries).toHaveLength(reads)
  })

  it('keeps the weeks apart', async () => {
    await installDataCacheFake()
    db.tables.xp_events = [xp(1, 'user-00001', 40, '2026-12-22T09:00:00.000Z'), xp(2, 'user-00001', 7, '2026-12-15T09:00:00.000Z')]
    expect((await LeaderboardAdminService.getLeaderboardData()).totalWeeklyXp).toBe(40)
    expect((await LeaderboardAdminService.getLeaderboardData({ weekStart: '2026-12-14' })).totalWeeklyXp).toBe(7)
  })

  it('does not keep a failed read', async () => {
    const { entries } = await installDataCacheFake()
    db.failing.set('xp_events', { message: 'timeout' })
    expect((await LeaderboardAdminService.getLeaderboardData()).failed).toBe(true)
    expect(entries.size).toBe(0)
    db.failing.clear()
    expect(await LeaderboardAdminService.getLeaderboardData()).toMatchObject({ failed: false, totalLearners: 120 })
  })

  it('is read again after an account is deleted', async () => {
    await installDataCacheFake()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    onTestFinished(() => void vi.unstubAllGlobals())
    await LeaderboardAdminService.getLeaderboardData()
    db.tables.users = db.tables.users.slice(1)
    // What the delete route calls.
    await invalidateLeaderboardCache({ expire: 0 })
    expect((await LeaderboardAdminService.getLeaderboardData()).totalLearners).toBe(119)
  })
})
