import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { AchievementsService } = await import('@/lib/admin/achievements-service')

/** 1:30 AM on 1 January in India; still 31 December in UTC. */
const NOW = new Date('2026-12-31T20:00:00Z')

const award = (user_id: string, badge_id: string, earned_at = '2026-12-10T06:00:00Z'): FakeRow => ({ user_id, badge_id, earned_at })
const certificate = (id: string, certificate_code: string, issued_at: string, extra: FakeRow = {}): FakeRow => ({
  id,
  user_id: `user-${id}`,
  certificate_code,
  type: 'full_curriculum',
  learner_name: `Person ${id}`,
  level: 5,
  career_title: 'PM',
  total_xp: 9000,
  lessons_completed: 90,
  modules_completed: 9,
  issued_at,
  ...extra,
})
const learners = (count: number) => Array.from({ length: count }, (_, i) => `u${String(i).padStart(4, '0')}`)

const seed = (tables: Record<string, FakeRow[]> = {}) => {
  db = new CappedDb({
    users: [],
    badges: [
      { id: 'b1', key: 'first_lesson' },
      { id: 'b2', key: 'module_complete' },
    ],
    user_badges: [],
    certificates: [],
    capstone_submissions: [],
    ...tables,
  })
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

describe('overview', () => {
  it('counts certificates without test ones, and starts the month at midnight in India', async () => {
    seed({
      user_badges: [award('a', 'b1')],
      certificates: [
        certificate('1', 'PMA-1', '2026-12-31T18:00:00Z'),
        certificate('2', 'PMA-2', '2026-12-31T19:00:00Z'),
        certificate('3', 'TEST-0001', '2026-12-31T19:30:00Z'),
      ],
    })
    const { kpis, failed } = await AchievementsService.getOverview()
    expect(failed).toBe(false)
    expect(kpis).toMatchObject({ badgesAwarded: 1, certificatesIssued: 2, certificatesThisMonth: 1 })
  })

  it('counts the same awards as the badges page, without badges that no longer exist', async () => {
    seed({
      badges: [
        { id: 'b1', key: 'first_lesson' },
        { id: 'b2', key: 'module_complete' },
        { id: 'b9', key: 'cpo_completion' },
      ],
      user_badges: [award('a', 'b1'), award('b', 'b1'), award('a', 'b2'), award('a', 'b9'), award('b', 'b9')],
    })
    const { kpis } = await AchievementsService.getOverview()
    expect(kpis.badgesAwarded).toBe(3)
    expect(kpis.badgesAwarded).toBe((await AchievementsService.getBadges()).kpis.totalAwards)
  })

  it.each(['badges', 'user_badges', 'certificates', 'capstone_submissions'])('says it failed when %s cannot be read', async (table) => {
    db.failing.set(table, { message: 'connection reset' })
    expect((await AchievementsService.getOverview()).failed).toBe(true)
  })
})

describe('badges', () => {
  it('counts the people behind each badge without reading every award', async () => {
    seed({ user_badges: [...learners(1200).map((id) => award(id, 'b1')), ...learners(30).map((id) => award(id, 'b2'))] })
    const { badges, kpis } = await AchievementsService.getBadges()
    const counts = Object.fromEntries(badges.map((badge) => [badge.key, badge.awardCount]))
    expect(counts).toMatchObject({ first_lesson: 1200, module_complete: 30 })
    expect(kpis.totalAwards).toBe(1230)
    expect(db.queriesFor('user_badges').every((query) => query.head)).toBe(true)
  })

  it.each(['badges', 'user_badges'])('says the list failed when %s cannot be read', async (table) => {
    db.failing.set(table, { message: 'connection reset' })
    expect(await AchievementsService.getBadges()).toMatchObject({ badges: [], failed: true })
  })

  it('shows the newest 50 people for a badge, and how many there are in all', async () => {
    const ids = learners(1200)
    seed({
      users: ids.map((id) => ({ id, name: `Person ${id}`, username: null, email: `${id}@example.test` })),
      user_badges: ids.map((id, i) => award(id, 'b1', new Date(Date.UTC(2026, 9, 1) + i * 60_000).toISOString())),
    })
    const detail = await AchievementsService.getBadgeDetail('first_lesson')
    expect(detail?.failed).toBe(false)
    expect(detail?.awardCount).toBe(1200)
    expect(detail?.earners).toHaveLength(50)
    expect(detail?.earners[0]).toMatchObject({ userId: 'u1199', learnerName: 'Person u1199' })
  })

  it.each(['badges', 'user_badges'])('marks the badge as not loaded when %s cannot be read', async (table) => {
    db.failing.set(table, { message: 'connection reset' })
    expect((await AchievementsService.getBadgeDetail('first_lesson'))?.failed).toBe(true)
  })
})

describe('certificates', () => {
  it('lists test certificates with a mark and leaves them out of the counts', async () => {
    seed({
      certificates: [
        certificate('1', 'PMA-1', '2026-12-31T18:00:00Z'),
        certificate('2', 'PMA-2', '2026-12-31T19:00:00Z', { type: 'module_completion' }),
        certificate('3', 'TEST-0001', '2026-12-31T19:30:00Z', { type: 'specialization' }),
      ],
    })
    const { certificates, total, kpis } = await AchievementsService.getCertificates()
    expect(total).toBe(3)
    expect(certificates.map(({ code, isTest }) => [code, isTest])).toEqual([
      ['TEST-0001', true],
      ['PMA-2', false],
      ['PMA-1', false],
    ])
    expect(kpis).toEqual({ totalIssued: 2, issuedThisMonth: 1, recentlyIssued: 2, distinctTypes: 2 })
  })

  it('finds a module certificate under both names the learner site has stored it with', async () => {
    seed({
      certificates: [
        certificate('1', 'PMA-1', '2026-12-01T06:00:00Z'),
        certificate('2', 'PMA-2', '2026-12-02T06:00:00Z', { type: 'module_completion' }),
        certificate('3', 'PMA-3', '2026-12-03T06:00:00Z', { type: 'module' }),
      ],
    })
    const codesOf = async (type: string | null) => (await AchievementsService.getCertificates('', type)).certificates.map(({ code }) => code)
    expect(await codesOf('module_completion')).toEqual(['PMA-3', 'PMA-2'])
    expect(await codesOf('full_curriculum')).toEqual(['PMA-1'])
    expect(await codesOf(null)).toEqual(['PMA-3', 'PMA-2', 'PMA-1'])
    expect((await AchievementsService.getCertificates()).kpis.distinctTypes).toBe(2)
  })

  it('loads a list of 1,200 certificates', async () => {
    seed({ certificates: learners(1200).map((id, i) => certificate(id, `PMA-${i}`, '2026-11-01T06:00:00Z')) })
    const result = await AchievementsService.getCertificates('', null, 48)
    expect(result.failed).toBe(false)
    expect(result.total).toBe(1200)
    expect(result.certificates).toHaveLength(25)
  })

  it('answers null for an unknown certificate and throws when it cannot be read', async () => {
    seed({ certificates: [certificate('1', 'PMA-1', '2026-12-01T06:00:00Z')] })
    expect(await AchievementsService.getCertificateDetail('nope')).toBeNull()
    expect(await AchievementsService.getCertificateDetail('1')).toMatchObject({ code: 'PMA-1', isTest: false })
    db.failing.set('certificates', { message: 'connection reset' })
    await expect(AchievementsService.getCertificateDetail('1')).rejects.toThrow('connection reset')
  })
})
