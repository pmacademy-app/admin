import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { MODULE_LESSON_MAP } from '@/lib/curriculum-registry'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { AdminConsoleService } = await import('@/lib/admin/service')

const NOW = new Date('2026-12-23T10:00:00Z')
const REGISTERED_LESSON_IDS = Object.values(MODULE_LESSON_MAP).flat()

const user = (id: string, extra: FakeRow = {}): FakeRow => ({
  id,
  email: `${id}@example.test`,
  name: `Person ${id}`,
  username: id,
  is_admin: false,
  is_fellow: false,
  total_xp: 100,
  level: 2,
  current_streak: 1,
  is_portfolio_public: false,
  goal: null,
  timezone: 'Asia/Kolkata',
  auth_provider: 'google',
  bio: null,
  avatar_url: null,
  linkedin_url: null,
  github_url: null,
  website_url: null,
  portfolio_verification_override: null,
  created_at: '2026-12-01T06:00:00Z',
  ...extra,
})
const lesson = (user_id: string, lesson_id: string): FakeRow => ({
  user_id,
  lesson_id,
  status: 'completed',
  completed_at: '2026-12-10T06:00:00Z',
})
const xp = (id: string, user_id: string, created_at: string): FakeRow => ({ id, user_id, created_at })
const people = (count: number, prefix = 'u') => Array.from({ length: count }, (_, i) => `${prefix}${String(i).padStart(4, '0')}`)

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
    reflections: [],
    user_flashcard_srs: [],
    email_queue: [],
    email_suppressions: [],
    in_app_notifications: [],
    contact_messages: [],
    referrals: [],
    ...tables,
  })
  db.rpcs.set('admin_active_users', () => [])
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  seed()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('user list', () => {
  it('counts everyone, and marks people we no longer email', async () => {
    seed({
      users: [user('a'), user('b', { email: 'Bounced@Example.test' }), user('c')],
      email_suppressions: [{ id: 's1', email: 'bounced@example.test', reason: 'bounce' }],
    })
    const { users, total } = await AdminConsoleService.getUsersOverview(25)
    expect(total).toBe(3)
    expect(users.filter((row) => row.isEmailSuppressed).map((row) => row.id)).toEqual(['b'])
  })

  it('shows each person once when everyone joined at the same moment', async () => {
    seed({ users: people(120).map((id) => user(id)) })
    const seen: string[] = []
    for (let page = 1; page <= 5; page++) {
      const result = await AdminConsoleService.getUsersOverview(25, '', {}, page)
      expect(result.total).toBe(120)
      seen.push(...result.users.map((row) => row.id))
    }
    expect(new Set(seen).size).toBe(120)
    expect(seen).toHaveLength(120)
  })

  it('reads all the completed lessons of a page, past 1,000 rows', async () => {
    const ids = people(25)
    seed({
      users: ids.map((id) => user(id)),
      user_lesson_progress: ids.flatMap((id) => REGISTERED_LESSON_IDS.slice(0, 45).map((lessonId) => lesson(id, lessonId))),
    })
    const { users } = await AdminConsoleService.getUsersOverview(25)
    expect(users.map((row) => row.progressPct)).toEqual(ids.map(() => 50))
  })

  it('finds the last active time of someone behind 1,000 newer events', async () => {
    seed({
      users: [user('busy'), user('quiet'), user('never')],
      xp_events: [
        ...Array.from({ length: 1200 }, (_, i) => xp(`x${i}`, 'busy', '2026-12-20T06:00:00Z')),
        xp('old', 'quiet', '2026-11-05T06:00:00Z'),
      ],
    })
    const { users } = await AdminConsoleService.getUsersOverview(25)
    const lastActive = Object.fromEntries(users.map((row) => [row.id, row.lastActiveAt]))
    expect(lastActive).toEqual({ busy: '2026-12-20T06:00:00Z', quiet: '2026-11-05T06:00:00Z', never: null })
  })

  it('does not look up every person in the sign-in service', async () => {
    seed({ users: people(25).map((id) => user(id)) })
    const lookup = vi.spyOn(db.auth.admin, 'getUserById')
    await AdminConsoleService.getUsersOverview(25)
    expect(lookup).not.toHaveBeenCalled()
  })

  it('pages through a filter that matches more people than fit in one request', async () => {
    const ids = people(400)
    seed({
      users: [...ids.map((id) => user(id)), ...people(50, 'z').map((id) => user(id))],
      user_lesson_progress: ids.map((id) => lesson(id, REGISTERED_LESSON_IDS[0])),
    })
    const { users, total, failed } = await AdminConsoleService.getUsersOverview(25, '', { progress: 'started' }, 16)
    expect(failed).toBeFalsy()
    expect(total).toBe(400)
    expect(users.map((row) => row.id)).toEqual(ids.slice(375))
  })

  it('applies search together with the filters', async () => {
    seed({
      users: [user('ann', { is_admin: true }), user('anna'), user('bob', { is_admin: true })],
    })
    const { users, total } = await AdminConsoleService.getUsersOverview(25, 'ann', { role: 'admin' })
    expect(total).toBe(1)
    expect(users.map((row) => row.id)).toEqual(['ann'])
  })

  it.each(['cpo_completion', 'pm_academy_graduate'])('shows full progress for a holder of the %s badge', async (key) => {
    seed({
      users: [user('a')],
      badges: [{ id: 'b1', key, name: 'Graduate', description: '', icon: 'Award' }],
      user_badges: [{ user_id: 'a', badge_id: 'b1', earned_at: '2026-12-10T06:00:00Z' }],
    })
    const { users } = await AdminConsoleService.getUsersOverview(25)
    expect(users[0].progressPct).toBe(100)
  })

  it.each(['users', 'user_lesson_progress', 'xp_events', 'badges', 'email_suppressions'])(
    'says the list failed when %s cannot be read',
    async (table) => {
      seed({ users: [user('a')] })
      db.failing.set(table, { message: 'connection reset' })
      const result = await AdminConsoleService.getUsersOverview(25)
      expect(result).toEqual({ users: [], total: 0, failed: true })
    }
  )
})

describe('how many people signed up', () => {
  it('is counted without reading anyone', async () => {
    seed({ users: Array.from({ length: 1200 }, (_, i) => user(`u${i}`)) })
    expect(await AdminConsoleService.countUsers()).toBe(1200)
    expect(db.queries.map(({ table, head }) => [table, head])).toEqual([['users', true]])
  })

  it('is unknown when the count fails, not zero', async () => {
    db.failing.set('users', { message: 'connection reset' })
    expect(await AdminConsoleService.countUsers()).toBeNull()
  })
})

describe('user numbers at the top of the page', () => {
  it('counts people, active learners, sign-ups and average progress', async () => {
    seed({
      users: [user('a'), user('b', { created_at: '2026-12-23T01:00:00Z' })],
      user_lesson_progress: REGISTERED_LESSON_IDS.slice(0, 18).map((id) => lesson('a', id)),
    })
    db.rpcs.set('admin_active_users', () => [{ user_id: 'a', active_before: false }])
    expect(await AdminConsoleService.getUsersKpis()).toEqual({
      totalUsers: 2,
      activeLearners30d: 1,
      newSignups24h: 1,
      avgCourseProgressPct: 10,
    })
  })

  it('leaves a number empty when it cannot be read, and keeps the others', async () => {
    seed({ users: [user('a')] })
    db.failing.set('user_lesson_progress', { message: 'connection reset' })
    db.rpcs.delete('admin_active_users')
    expect(await AdminConsoleService.getUsersKpis()).toEqual({
      totalUsers: 1,
      activeLearners30d: null,
      newSignups24h: 0,
      avgCourseProgressPct: null,
    })
  })
})

describe('user details', () => {
  it('counts answered questions past 1,000 and lists each quiz once in the activity', async () => {
    const [first, second] = REGISTERED_LESSON_IDS
    seed({
      users: [user('a')],
      quiz_attempts: [
        ...Array.from({ length: 1500 }, (_, i) => ({
          id: `q${i}`,
          user_id: 'a',
          lesson_id: first,
          is_correct: i % 2 === 0,
          attempted_at: '2026-12-10T06:00:00Z',
        })),
        { id: 'z1', user_id: 'a', lesson_id: second, is_correct: true, attempted_at: '2026-12-12T06:00:00Z' },
      ],
    })
    const detail = await AdminConsoleService.getUserDetailData('a')
    expect(detail?.learning.questionsAnswered).toBe(1501)
    expect(detail?.learning.quizAvgScore).toBe(50)
    const quizzes = detail?.activity.filter((item) => item.type === 'quiz_attempted') ?? []
    expect(quizzes.map((item) => item.timestamp)).toEqual(['2026-12-12T06:00:00Z', '2026-12-10T06:00:00Z'])
    expect(quizzes[1].detail).toContain('750 of 1,500 correct')
  })

  it('leaves drafts out of submitted capstones and flags test certificates', async () => {
    const capstone = (id: string, status: string): FakeRow => ({
      id,
      user_id: 'a',
      module_slug: id,
      status,
      is_public: false,
      submitted_at: '2026-12-10T06:00:00Z',
    })
    const certificate = (id: string, code: string): FakeRow => ({
      id,
      user_id: 'a',
      type: 'full_curriculum',
      certificate_code: code,
      issued_at: '2026-12-11T06:00:00Z',
    })
    seed({
      users: [user('a')],
      capstone_submissions: [capstone('discovery', 'draft'), capstone('design', 'submitted')],
      certificates: [certificate('c1', 'PMA-2026-AAAA'), certificate('c2', 'TEST-0001')],
    })
    const detail = await AdminConsoleService.getUserDetailData('a')
    expect(detail?.capstonesSubmitted).toBe(1)
    expect(detail?.activity.filter((item) => item.type === 'capstone_submitted')).toHaveLength(1)
    expect(detail?.certificatesCount).toBe(1)
    expect(detail?.achievements.certificates.map(({ code, isTest }) => [code, isTest])).toEqual(
      expect.arrayContaining([['PMA-2026-AAAA', false], ['TEST-0001', true]])
    )
  })

  it('keeps an odd email address inside its own filter', async () => {
    seed({ users: [user('a', { email: 'a,status.neq.x@example.test' })] })
    await AdminConsoleService.getUserDetailData('a')
    const [query] = db.queriesFor('contact_messages')
    expect(query.filters[0].value).toBe('user_id.eq.a,email.eq."a,status.neq.x@example.test"')
  })

  it('answers null only when there is no such person', async () => {
    expect(await AdminConsoleService.getUserDetailData('nobody')).toBeNull()
  })

  it.each([
    'users',
    'user_lesson_progress',
    'quiz_attempts',
    'capstone_submissions',
    'certificates',
    'user_badges',
    'reflections',
    'user_flashcard_srs',
    'email_queue',
    'in_app_notifications',
    'contact_messages',
    'xp_events',
    'referrals',
  ])('throws when %s cannot be read, so it is not shown as "not found" or as zero', async (table) => {
    seed({ users: [user('a')] })
    db.failing.set(table, { message: 'connection reset' })
    await expect(AdminConsoleService.getUserDetailData('a')).rejects.toThrow('connection reset')
  })
})
