import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { installDataCacheFake } from './helpers/data-cache-fake'
import { getLessonIdsForModule } from '@/lib/curriculum-registry'

/**
 * One overview load used to read the XP rows of a range three times and page through each of
 * them alone. These tests hold the number of reads down, and the numbers where they were.
 */

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { loadDashboardFunnel, loadDashboardKpis, loadDashboardSeries, loadDashboardStartedLearners } = await import('@/lib/admin/dashboard-service')
const { AnalyticsService } = await import('@/lib/admin/analytics-service')
const { ADMIN_CACHE_TAGS } = await import('@/lib/admin/cache-tags')

/** 3:30 PM on Wednesday 23 December in India. */
const NOW = new Date('2026-12-23T10:00:00Z')
const LESSONS = getLessonIdsForModule('foundations')
const DAY_MS = 24 * 60 * 60 * 1000
const GROWING_TABLES = ['xp_events', 'quiz_attempts', 'user_lesson_progress']

const PEOPLE = Array.from({ length: 700 }, (_, i) => `person-${String(i).padStart(4, '0')}`)
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS).toISOString()
const id = (...parts: Array<string | number>) => parts.join('-')

/** Every person earns 10 XP and answers a question on each of 4 days, two of them in the last week. */
const busyMonth = (): Record<string, FakeRow[]> => ({
  users: PEOPLE.map((person, i) => ({ id: person, created_at: daysAgo(i % 40), level: 1 })),
  xp_events: [
    ...PEOPLE.flatMap((person) => [1, 3, 9, 12].map((days) => ({ id: id(person, days), user_id: person, xp_amount: 10, source_type: 'theory_read', created_at: daysAgo(days) }))),
    { id: 'no-person', user_id: null, xp_amount: 7, source_type: 'streak', created_at: daysAgo(1) },
  ],
  quiz_attempts: PEOPLE.flatMap((person) =>
    [1, 3, 9, 12].map((days) => ({ id: id(person, days), user_id: person, lesson_id: LESSONS[0], is_correct: days === 1, attempted_at: daysAgo(days) }))
  ),
  user_lesson_progress: PEOPLE.flatMap((person) => [
    { user_id: person, lesson_id: LESSONS[0], status: 'completed', completed_at: daysAgo(2) },
    { user_id: person, lesson_id: LESSONS[1], status: 'completed', completed_at: daysAgo(9) },
  ]),
  capstone_submissions: [],
  certificates: [],
  user_badges: [],
})

const activeUsersInWindow = ({ p_from, p_to }: Record<string, unknown>) => {
  const from = Date.parse(p_from as string)
  const to = Date.parse(p_to as string)
  const at = (row: FakeRow) => Date.parse(row.created_at as string)
  const rows = db.tables.xp_events.filter((row) => row.user_id !== null)
  const active = new Set(rows.filter((row) => at(row) >= from && at(row) <= to).map((row) => row.user_id))
  const before = new Set(rows.filter((row) => at(row) < from).map((row) => row.user_id))
  return [...active].map((user_id) => ({ user_id, active_before: before.has(user_id) }))
}

const loadOverview = () =>
  Promise.all([loadDashboardKpis('7d'), loadDashboardStartedLearners('7d'), loadDashboardSeries('7d'), loadDashboardFunnel()])

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = new CappedDb(busyMonth())
  db.rpcs.set('admin_active_users', activeUsersInWindow)
  db.rpcs.set('admin_user_stats', () => ({ total: PEOPLE.length, public_portfolios: 0, streaks: [PEOPLE.length, 0, 0, 0, 0, 0] }))
  db.rpcs.set('admin_lesson_completion_stats', () => ({ modules: [] }))
  db.rpcs.set('admin_flashcard_stats', () => ({ total: 0, distinct_users: 0 }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('reading a range once', () => {
  it('shares each large table between the cards and the charts', async () => {
    const [{ kpis }, , { series }] = await loadOverview()

    expect(kpis).toMatchObject({ activeLearners: 700, xpEarned: 14_007, lessonsCompleted: 700 })
    expect(kpis.trends).toMatchObject({ activeLearners: 0, lessonsCompleted: 0 })
    expect(series.reduce((sum, point) => sum + point.questionsAnswered, 0)).toBe(1_400)
    expect(series.find((point) => point.date === '2026-12-22')).toMatchObject({ activeLearners: 700, returningLearners: 700 })

    // Two pages of people, and one look for rows without a person.
    expect(db.queriesFor('xp_events')).toHaveLength(3)
    expect(db.queriesFor('quiz_attempts')).toHaveLength(3)
    // The range, and everything since launch for the funnel.
    expect(db.queriesFor('user_lesson_progress')).toHaveLength(4)
  })

  it('shows the same numbers on the dashboard and in analytics', async () => {
    const [{ kpis }, , { series }] = await loadOverview()
    const { overview, learners, learning } = await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '7d' })
    for (const key of ['activeLearners', 'newUsers', 'lessonsCompleted', 'xpEarned', 'certificatesIssued', 'totalUsers'] as const) {
      expect([key, overview.kpis[key], overview.kpis.trends[key]]).toEqual([key, kpis[key], kpis.trends[key]])
    }
    expect(overview.consolidatedSeries).toEqual(series)
    expect(learning.quizStats).toMatchObject({ questionsAnswered: 1_400, correctAnswers: 700, quizzesTaken: 700, avgScorePct: 50 })
    expect(learners).toMatchObject({ newLearners: 0, returningLearners: 700 })
  })

  it('counts who was active in the last day, week and month up to now, whatever the range', async () => {
    db.tables.xp_events.push(
      { id: 'today', user_id: PEOPLE[0], xp_amount: 5, source_type: 'streak', created_at: daysAgo(0.5) },
      { id: 'old', user_id: 'person-gone-quiet', xp_amount: 5, source_type: 'streak', created_at: daysAgo(31) }
    )
    for (const range of [{ rangeKey: '7d' }, { rangeKey: 'custom', from: '2026-10-01', to: '2026-10-05' }] as const) {
      const { learners } = await AnalyticsService.getAnalyticsWorkspaceData(range)
      // Yesterday at this exact time is still within the last 24 hours.
      expect(learners).toMatchObject({ dau: 700, wau: 700, mau: 700 })
    }
    db.tables.xp_events = db.tables.xp_events.filter((row) => row.id === 'today' || row.id === 'old')
    expect((await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '7d' })).learners).toMatchObject({ dau: 1, wau: 1, mau: 1 })
  })
})

describe('what is kept in the cache', () => {
  it('keeps totals, not rows, and reads nothing again for the same range', async () => {
    const { entries } = await installDataCacheFake()
    await loadOverview()
    for (const [key, { value, tags }] of entries) {
      expect(value, key).not.toContain('person-0')
      expect(value.length, key).toBeLessThan(50_000)
      expect(tags, key).toEqual(expect.arrayContaining([ADMIN_CACHE_TAGS.dashboard, ADMIN_CACHE_TAGS.analytics]))
    }

    const reads = db.queries.length
    vi.setSystemTime(NOW.getTime() + 60_000)
    await loadOverview()
    expect(db.queries).toHaveLength(reads)
  })

  it('keeps ranges apart, also when both end today', async () => {
    await installDataCacheFake()
    const xpOf = async (...range: Parameters<typeof loadDashboardKpis>) => (await loadDashboardKpis(...range)).kpis.xpEarned
    expect(await xpOf('7d')).toBe(14_007)
    expect(await xpOf('30d')).toBe(28_007)
    expect(await xpOf('custom', '2026-12-10', '2026-12-14')).toBe(14_000)
  })

  it('still shows the cards when nobody can say who was active before, but not the chart, and keeps neither', async () => {
    await installDataCacheFake()
    db.rpcs.delete('admin_active_users')
    const [kpis, , series] = await loadOverview()
    expect(kpis).toMatchObject({ failed: false, kpis: { activeLearners: 700, xpEarned: 14_007 } })
    expect(series).toEqual({ series: [], failed: true })

    db.rpcs.set('admin_active_users', activeUsersInWindow)
    expect((await loadDashboardSeries('7d')).failed).toBe(false)
  })

  it('fails the cards and the chart, and keeps nothing, when a table cannot be read', async () => {
    for (const table of GROWING_TABLES) {
      const { entries } = await installDataCacheFake()
      entries.clear()
      db.failing.set(table, { message: 'timeout' })
      const [, , series] = await loadOverview()
      expect(series, table).toEqual({ series: [], failed: true })
      db.failing.clear()
      expect((await loadDashboardSeries('7d')).failed, table).toBe(false)
    }
  })
})
