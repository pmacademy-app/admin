import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { getLessonIdsForModule } from '@/lib/curriculum-registry'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { AnalyticsService } = await import('@/lib/admin/analytics-service')
const { loadDashboardFunnel } = await import('@/lib/admin/dashboard-service')

/** 3:30 PM on Wednesday 23 December in India. */
const NOW = new Date('2026-12-23T10:00:00Z')
const YESTERDAY = '2026-12-22T05:00:00Z'
const LESSON = getLessonIdsForModule('foundations')[0]

const user = (id: string, level: number | null = 1): FakeRow => ({ id, created_at: '2026-11-01T06:00:00Z', level })
const xp = (id: string, user_id: string | null, source_type: string, xp_amount: number, created_at = YESTERDAY): FakeRow => ({
  id,
  user_id,
  source_type,
  xp_amount,
  created_at,
})
const answer = (id: string, user_id: string | null, is_correct: boolean, lesson_id = LESSON): FakeRow => ({
  id,
  user_id,
  is_correct,
  lesson_id,
  attempted_at: YESTERDAY,
})

const seed = (tables: Record<string, FakeRow[]> = {}) => {
  db = new CappedDb({
    users: [],
    xp_events: [],
    user_lesson_progress: [],
    quiz_attempts: [],
    capstone_submissions: [],
    certificates: [],
    user_badges: [],
    ...tables,
  })
  db.rpcs.set('admin_user_stats', () => ({ total: db.tables.users.length, public_portfolios: 0, streaks: [db.tables.users.length, 0, 0, 0, 0, 0] }))
  db.rpcs.set('admin_active_users', () => [])
  db.rpcs.set('admin_lesson_completion_stats', () => ({ modules: [] }))
  db.rpcs.set('admin_flashcard_stats', () => ({ total: 0, distinct_users: 0 }))
}
const load = (rangeKey: 'today' | '7d' | '30d' = '7d') => AnalyticsService.getAnalyticsWorkspaceData({ rangeKey })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  seed()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('analytics numbers', () => {
  it('shows the same funnel as the dashboard', async () => {
    seed({
      users: ['a', 'b', 'c'].map((id) => user(id)),
      user_lesson_progress: [{ user_id: 'a', lesson_id: LESSON, status: 'completed', completed_at: '2026-10-01T05:00:00Z' }],
      // An answer from someone in the range says nothing about the all-time funnel.
      quiz_attempts: [answer('1', 'b', true), answer('2', null, true)],
    })
    const data = await load()
    expect(data.failed).toBeUndefined()
    expect(data.overview.funnel).toEqual((await loadDashboardFunnel()).funnel)
    expect(data.overview.funnel.map((stage) => stage.count)).toEqual([3, 1, 0, 0, 0])
    expect(data.overview.kpis.startedLearners).toBe(1)
  })

  it('names every XP source the learner site writes', async () => {
    const written = ['theory_read', 'quiz_correct', 'quiz_bonus', 'flashcard', 'reflection', 'capstone', 'streak', 'referral']
    seed({ users: [user('a')], xp_events: [...written.map((source, i) => xp(String(i), 'a', source, 10 + i)), xp('reset', 'a', 'user_reset', -900)] })
    const { xpBySource, xpEarned } = (await load()).engagement
    expect(Object.fromEntries(xpBySource.map((row) => [row.source, row.label]))).toEqual({
      theory_read: 'Lessons read',
      quiz_correct: 'Quiz answers',
      quiz_bonus: 'Perfect quiz bonus',
      flashcard: 'Flashcards reviewed',
      reflection: 'Reflections',
      capstone: 'Capstones',
      streak: 'Daily streak',
      referral: 'Friends invited',
    })
    expect(xpEarned).toBe(written.reduce((sum, _, i) => sum + 10 + i, 0))
  })

  it('groups an XP source it does not know as Other', async () => {
    seed({ users: [user('a')], xp_events: [xp('1', 'a', 'brand_new', 5), xp('2', 'a', 'another_new', 5)] })
    expect((await load()).engagement.xpBySource).toEqual([{ source: 'other', label: 'Other', xp: 10, percentage: 100 }])
  })

  it('uses the nine learner levels', async () => {
    const levels = [null, 1, 1, 2, 5, 6, 7, 8, 9, 9]
    seed({ users: levels.map((level, i) => user(`u${i}`, level)) })
    const { levelDistribution } = (await load()).learners
    expect(levelDistribution.map((row) => row.count)).toEqual([3, 1, 0, 0, 1, 1, 1, 1, 2])
    expect(levelDistribution[1]).toEqual({ level: 2, label: 'Level 2 (Junior PM)', count: 1, percentage: 10 })
    expect(new Set(levelDistribution.map((row) => row.label)).size).toBe(9)
  })

  it('counts answered questions, and scores a quiz per learner and lesson', async () => {
    const other = getLessonIdsForModule('foundations')[1]
    seed({
      users: [user('a'), user('b')],
      quiz_attempts: [
        // a: 3 of 4 right in one quiz, 0 of 1 in another. b: all right.
        answer('1', 'a', true), answer('2', 'a', true), answer('3', 'a', true), answer('4', 'a', false),
        answer('5', 'a', false, other),
        answer('6', 'b', true),
      ],
    })
    expect((await load()).learning.quizStats).toEqual({
      questionsAnswered: 6,
      correctAnswers: 4,
      correctPct: 66.7,
      quizzesTaken: 3,
      avgScorePct: 58.3,
      scoreDistribution: [
        { range: '90–100%', count: 1 },
        { range: '70–89%', count: 1 },
        { range: '50–69%', count: 0 },
        { range: '0–49%', count: 1 },
      ],
    })
  })

  it('has no quiz percentage when nobody answered', async () => {
    expect((await load()).learning.quizStats).toMatchObject({ questionsAnswered: 0, correctPct: null, avgScorePct: null })
  })

  it('counts badges earned in the range, not since launch', async () => {
    seed({
      users: [user('a')],
      user_badges: [
        { user_id: 'a', badge_id: 'old', earned_at: '2026-10-01T05:00:00Z' },
        { user_id: 'a', badge_id: 'new', earned_at: YESTERDAY },
      ],
    })
    expect((await load()).outcomes.badgesAwarded).toBe(1)
  })

  it('leaves out capstone drafts and test certificates', async () => {
    seed({
      users: [user('a')],
      capstone_submissions: [
        { id: '1', user_id: 'a', status: 'draft', submitted_at: YESTERDAY },
        { id: '2', user_id: 'a', status: 'submitted', submitted_at: YESTERDAY },
        { id: '3', user_id: 'a', status: 'reviewed', submitted_at: YESTERDAY },
      ],
      certificates: [
        { id: '1', user_id: 'a', type: 'module_completion', certificate_code: 'PRD-1', issued_at: YESTERDAY },
        { id: '2', user_id: 'a', type: 'full_curriculum', certificate_code: 'TEST-0001', issued_at: YESTERDAY },
      ],
    })
    const data = await load()
    expect(data.outcomes).toMatchObject({ capstonesSubmitted: 2, capstonesReviewed: 1, certificatesIssued: 1 })
    expect(data.overview.kpis.certificatesIssued).toBe(1)
    expect(data.outcomes.certificateSeries.find((point) => point.date === '2026-12-22')?.count).toBe(1)
  })

  it('compares today so far with the same hours yesterday and ignores rows without a person', async () => {
    seed({
      users: [user('a'), user('b')],
      xp_events: [
        xp('1', 'a', 'theory_read', 10, '2026-12-23T05:00:00Z'),
        xp('2', 'a', 'theory_read', 10, '2026-12-22T05:00:00Z'),
        xp('3', null, 'theory_read', 0, '2026-12-22T05:00:00Z'),
        xp('4', 'b', 'theory_read', 90, '2026-12-22T15:00:00Z'),
      ],
    })
    const { trends } = (await load('today')).overview.kpis
    expect(trends).toMatchObject({ activeLearners: 0, xpEarned: 0 })
  })

  it('marks the running day in every chart', async () => {
    const data = await load()
    for (const series of [data.overview.consolidatedSeries, data.engagement.dailyXpSeries, data.outcomes.certificateSeries]) {
      expect(series.map((point) => point.inProgress ?? false)).toEqual([false, false, false, false, false, false, true])
    }
  })

  it('says the page failed when the levels or the funnel could not be read', async () => {
    seed({ users: [user('a')] })
    db.failing.set('user_lesson_progress', { message: 'timeout' })
    const data = await load()
    expect(data.failed).toBe(true)
    expect(data.overview.funnel).toEqual([])
  })
})
