import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { getLessonIdsForModule } from '@/lib/curriculum-registry'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { loadDashboardFunnel, loadDashboardKpis, loadDashboardRecentActivity, loadDashboardSeries, loadDashboardStartedLearners } =
  await import('@/lib/admin/dashboard-service')
const { dateKeyReader, eachDay, previousRange, resolveRange, toDateKey } = await import('@/lib/admin/dashboard-aggregation')

/** 3:30 PM on Wednesday 23 December in India. */
const NOW = new Date('2026-12-23T10:00:00Z')
const LESSON = getLessonIdsForModule('foundations')[0]

const user = (id: string, created_at = '2026-11-01T06:00:00Z'): FakeRow => ({ id, name: `Person ${id}`, email: `${id}@example.test`, created_at, goal: null })
const xp = (id: string, user_id: string | null, xp_amount: number, created_at: string): FakeRow => ({ id, user_id, xp_amount, created_at, source_type: 'theory_read' })
const lesson = (user_id: string, completed_at: string, lesson_id = LESSON): FakeRow => ({ user_id, lesson_id, completed_at, status: 'completed' })
const certificate = (id: string, user_id: string, certificate_code: string, issued_at: string): FakeRow => ({
  id,
  user_id,
  type: 'full_curriculum',
  certificate_code,
  issued_at,
  learner_name: `Person ${user_id}`,
})
const capstone = (id: string, user_id: string, status: string, submitted_at: string, module_slug = 'discovery'): FakeRow => ({ id, user_id, status, submitted_at, module_slug, brief_version: 1 })

const seed = (tables: Record<string, FakeRow[]> = {}) => {
  db = new CappedDb({
    users: [],
    xp_events: [],
    user_lesson_progress: [],
    quiz_attempts: [],
    capstone_submissions: [],
    certificates: [],
    badges: [],
    user_badges: [],
    ...tables,
  })
  db.rpcs.set('admin_active_users', () => [])
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  seed()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('comparison window', () => {
  it('compares today so far with the same hours yesterday', () => {
    const previous = previousRange(resolveRange('today'))
    expect(previous.start.toISOString()).toBe('2026-12-21T18:30:00.000Z')
    expect(previous.end.toISOString()).toBe('2026-12-22T10:00:00.000Z')
  })

  it('shifts a week by seven whole days, so both weeks stop at the same time of day', () => {
    const previous = previousRange(resolveRange('7d'))
    expect(previous.start.toISOString()).toBe('2026-12-09T18:30:00.000Z')
    expect(previous.end.toISOString()).toBe('2026-12-16T10:00:00.000Z')
  })

  it('shifts finished custom days without overlapping them', () => {
    const range = resolveRange('custom', '2026-12-10', '2026-12-12')
    const previous = previousRange(range)
    expect(previous.end.getTime()).toBe(range.start.getTime() - 1)
    expect(previous.start.toISOString()).toBe('2026-12-06T18:30:00.000Z')
  })

  it.each([
    ['2026-12-23', 'today'],
    ['2026-12-17', '7d'],
    ['2026-11-24', '30d'],
  ] as const)('covers the same hours from %s to today as the %s preset', (from, preset) => {
    const { start, end } = resolveRange(preset)
    expect(resolveRange('custom', from, '2026-12-23')).toMatchObject({ start, end })
  })

  it('ends a custom range that runs into the future now, so the days to come are not compared with full days', () => {
    const range = resolveRange('custom', '2026-12-01', '2026-12-31')
    expect(range.end).toEqual(NOW)
    expect(eachDay(range)).toHaveLength(23)
    const previous = previousRange(range)
    expect(previous.start.toISOString()).toBe('2026-11-07T18:30:00.000Z')
    expect(previous.end.toISOString()).toBe('2026-11-30T10:00:00.000Z')
  })

  it('does not build thousands of years of days for a mistyped year', () => {
    expect(resolveRange('custom', '0002-12-10', '2026-12-12').start).toEqual(resolveRange('custom', '2020-01-01', '2026-12-12').start)
    expect(resolveRange('custom', '0002-12-10', '0003-12-12')).toMatchObject({ start: resolveRange('30d').start })
  })

  it('shows the last 30 days for a custom range that has not begun', () => {
    const { start, end } = resolveRange('30d')
    expect(resolveRange('custom', '2026-12-24', '2026-12-31')).toMatchObject({ start, end })
    expect(resolveRange('custom', '2027-01-31', '2027-01-01')).toMatchObject({ start, end })
  })

  it("does not compare this morning with all of yesterday on the dashboard", async () => {
    seed({
      users: [user('a')],
      xp_events: [
        xp('1', 'a', 10, '2026-12-23T05:00:00Z'),
        xp('2', 'a', 10, '2026-12-22T05:00:00Z'),
        // Yesterday evening: after the time of day it is now.
        xp('3', 'a', 90, '2026-12-22T15:00:00Z'),
      ],
    })
    const { kpis } = await loadDashboardKpis('today')
    expect(kpis.xpEarned).toBe(10)
    expect(kpis.trends.xpEarned).toBe(0)
    expect((await loadDashboardKpis('custom', '2026-12-23', '2026-12-23')).kpis).toEqual(kpis)
  })

  it('ends the chart of a custom range with today, marked as still running', async () => {
    const { series } = await loadDashboardSeries('custom', '2026-12-21', '2026-12-31')
    expect(series.map(({ date, inProgress }) => [date, inProgress])).toEqual([
      ['2026-12-21', undefined],
      ['2026-12-22', undefined],
      ['2026-12-23', true],
    ])
  })
})

describe('the day a row belongs to', () => {
  it.each(['Asia/Kolkata', 'Asia/Kathmandu', 'America/New_York', 'UTC'])('is the same for many rows as for one, in %s', (timeZone) => {
    const readKey = dateKeyReader(timeZone)
    // Every 7 minutes and 1 ms over three days, across both clock changes in New York.
    for (const start of ['2026-03-07T00:00:00Z', '2026-10-31T00:00:00Z', '2026-12-30T00:00:00Z']) {
      for (let i = 0; i < 620; i++) {
        const date = new Date(Date.parse(start) + i * 420_001)
        expect(readKey(date.toISOString())).toBe(toDateKey(date, timeZone))
      }
    }
  })

  it('refuses a date it cannot read', () => {
    expect(() => dateKeyReader('UTC')('yesterday')).toThrow(RangeError)
  })
})

describe('dashboard key numbers', () => {
  it('leaves test certificates out and does not let a progress reset lower the XP earned', async () => {
    seed({
      users: [user('a')],
      xp_events: [xp('1', 'a', 40, '2026-12-22T05:00:00Z'), xp('2', 'a', -500, '2026-12-22T06:00:00Z')],
      certificates: [
        certificate('1', 'a', 'PRD-1', '2026-12-20T05:00:00Z'),
        certificate('2', 'a', 'TEST-0001', '2026-12-20T05:00:00Z'),
      ],
    })
    const { kpis, failed } = await loadDashboardKpis('7d')
    expect(failed).toBe(false)
    expect(kpis.certificatesIssued).toBe(1)
    expect(kpis.xpEarned).toBe(40)
  })

  it('counts course completion from finished lessons, not from one badge key', async () => {
    const everyLesson = ['foundations', 'discovery', 'design', 'execution', 'growth', 'leadership', 'technical', 'strategy', 'capstone'].flatMap(getLessonIdsForModule)
    seed({ users: [user('a'), user('b')], user_lesson_progress: everyLesson.map((id) => lesson('a', '2026-12-01T05:00:00Z', id)) })
    expect((await loadDashboardKpis('7d')).kpis.courseCompletionPct).toBe(50)
  })

  it('loads the started learners card with its trend', async () => {
    seed({
      users: ['a', 'b', 'c'].map((id) => user(id)),
      user_lesson_progress: [lesson('a', '2026-11-02T05:00:00Z'), lesson('b', '2026-12-22T05:00:00Z')],
    })
    expect(await loadDashboardStartedLearners('7d')).toEqual({ startedLearners: 2, startedLearnersTrend: 100, failed: false })
  })

  it('marks the started learners card and the funnel as failed when progress cannot be read', async () => {
    seed({ users: [user('a')] })
    db.failing.set('user_lesson_progress', { message: 'timeout' })
    expect(await loadDashboardStartedLearners('7d')).toEqual({ startedLearners: 0, startedLearnersTrend: null, failed: true })
    expect(await loadDashboardFunnel()).toEqual({ funnel: [], failed: true })
  })

  it('reads completed lessons once since launch and once for the range when everything loads together', async () => {
    seed({ users: [user('a')], user_lesson_progress: [lesson('a', '2026-12-22T05:00:00Z')] })
    await Promise.all([loadDashboardKpis('7d'), loadDashboardStartedLearners('7d'), loadDashboardSeries('7d'), loadDashboardFunnel()])
    expect(db.queriesFor('user_lesson_progress')).toHaveLength(2)
  })

  it('never shows a funnel step above 100% of sign-ups', async () => {
    seed({
      users: [user('a'), user('b')],
      user_lesson_progress: getLessonIdsForModule('foundations').map((id) => lesson('a', '2026-12-01T05:00:00Z', id)),
      certificates: [1, 2, 3].map((n) => certificate(String(n), 'a', `PRD-${n}`, '2026-12-02T05:00:00Z')),
    })
    const { funnel } = await loadDashboardFunnel()
    expect(funnel.map((stage) => [stage.label, stage.count, stage.pctOverall])).toEqual([
      ['Signed up', 2, 100],
      ['Completed a lesson', 1, 50],
      ['Finished a module', 1, 50],
      ['Submitted a capstone', 0, 0],
      ['Earned the full certificate', 1, 50],
    ])
  })
})

describe('dashboard charts', () => {
  it('marks only the day that is still running', async () => {
    const { series } = await loadDashboardSeries('7d')
    expect(series).toHaveLength(7)
    expect(series[6]).toMatchObject({ date: '2026-12-23', inProgress: true })
    expect(series.slice(0, 6).every((point) => !('inProgress' in point))).toBe(true)
  })

  it('marks no day when the range is over', async () => {
    const { series } = await loadDashboardSeries('custom', '2026-12-10', '2026-12-12')
    expect(series.some((point) => point.inProgress)).toBe(false)
  })

  it('does not count a saved capstone draft as a submission', async () => {
    seed({
      users: [user('a')],
      capstone_submissions: [
        capstone('1', 'a', 'draft', '2026-12-22T05:00:00Z'),
        capstone('2', 'a', 'submitted', '2026-12-22T05:00:00Z'),
      ],
      quiz_attempts: [1, 2, 3].map((n) => ({ id: String(n), user_id: 'a', attempted_at: '2026-12-22T05:00:00Z', lesson_id: LESSON, is_correct: true })),
    })
    const { series } = await loadDashboardSeries('7d')
    expect(series.find((point) => point.date === '2026-12-22')).toMatchObject({ capstonesSubmitted: 1, questionsAnswered: 3 })
  })
})

describe('recent activity', () => {
  it('leaves out drafts and test certificates and names the module', async () => {
    seed({
      users: [user('a')],
      certificates: [
        certificate('1', 'a', 'TEST-0001', '2026-12-22T05:00:00Z'),
        certificate('2', 'a', 'PRD-2', '2026-12-21T05:00:00Z'),
      ],
      capstone_submissions: [
        capstone('1', 'a', 'draft', '2026-12-22T07:00:00Z'),
        capstone('2', 'a', 'submitted', '2026-12-22T06:00:00Z', 'discovery'),
      ],
    })
    const { recentActivity, failed } = await loadDashboardRecentActivity()
    expect(failed).toBe(false)
    expect(recentActivity.map((item) => item.id)).toEqual(['cap-2', 'cert-2', 'reg-a'])
    expect(recentActivity[0].entity).not.toBe('discovery')
  })
})
