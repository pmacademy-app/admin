import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { installDataCacheFake } from './helpers/data-cache-fake'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { FunnelService } = await import('@/lib/admin/funnel-service')
const { REVALIDATABLE_ADMIN_TAGS } = await import('@/lib/admin/cache-tags')

const NOW = new Date('2026-12-23T10:00:00Z')

const user = (id: string, over: FakeRow = {}): FakeRow => ({
  id,
  created_at: '2026-12-01T09:00:00Z',
  onboarding_completed: false,
  onboarding_step_reached: null,
  terms_accepted_at: null,
  ...over,
})
const progress = (user_id: string, over: FakeRow = {}): FakeRow => ({
  user_id,
  lesson_id: 'found-1',
  status: 'in_progress',
  theory_read_at: null,
  completed_at: null,
  quiz_attempts: 0,
  deep_dive_opened_at: null,
  ...over,
})
let nextId = 0
const xp = (user_id: string, created_at: string, source_type = 'flashcard'): FakeRow => ({
  id: `x${String(nextId++).padStart(5, '0')}`,
  user_id,
  source_type,
  created_at,
})
const capstone = (id: string, user_id: string, status: string): FakeRow => ({ id, user_id, module_slug: 'foundations', status })

const seed = (tables: Partial<Record<string, FakeRow[]>>) => {
  db = new CappedDb({
    users: tables.users ?? [],
    user_lesson_progress: tables.user_lesson_progress ?? [],
    xp_events: tables.xp_events ?? [],
    capstone_submissions: tables.capstone_submissions ?? [],
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  seed({})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the activation funnel', () => {
  it('counts every step among the people who signed up, so no step passes 100%', async () => {
    seed({
      users: [user('a', { onboarding_completed: true }), user('b')],
      user_lesson_progress: [progress('a', { status: 'completed', theory_read_at: '2026-12-02T09:00:00Z' }), progress('gone')],
    })
    // More sign-in accounts than learners, all confirmed: this used to read as 200% "Email verified".
    db.authUsers = ['a', 'b', 'c', 'd'].map((id) => ({ id, email_confirmed_at: '2026-12-01T09:00:00Z' }))

    const { stages, registered } = await FunnelService.getActivationFunnel()
    expect(registered).toBe(2)
    expect(stages.map(({ key, count, pctOverall }) => [key, count, pctOverall])).toEqual([
      ['registered', 2, 100],
      ['onboarded', 1, 50],
      ['opened', 1, 50],
      ['theory', 1, 50],
      ['completed', 1, 50],
    ])
  })

  it('counts reviewers among the people who opened a lesson', async () => {
    seed({
      users: [user('a'), user('b'), user('c')],
      user_lesson_progress: [progress('a')],
      // b and c reviewed cards but have no lesson row any more (their progress was reset).
      xp_events: [xp('a', '2026-12-20T09:00:00Z'), xp('b', '2026-12-20T09:00:00Z'), xp('c', '2026-12-20T09:00:00Z')],
    })
    const { review, reviewPctOfOpeners } = await FunnelService.getActivationFunnel()
    expect(review.usersEverReviewed).toBe(1)
    expect(reviewPctOfOpeners).toBe(100)
  })

  it('does not count a saved draft as a submitted capstone', async () => {
    seed({
      users: [user('a'), user('b')],
      capstone_submissions: [capstone('1', 'a', 'draft'), capstone('2', 'b', 'submitted'), capstone('3', 'b', 'reviewed')],
    })
    const { capstone: capstones } = await FunnelService.getActivationFunnel()
    expect(capstones.distinctLearners).toBe(1)
    expect(capstones.submittedOrReviewed).toBe(2)
    expect(capstones.awaitingReview).toBe(1)
  })

  it('counts a return on the second day after sign-up as day 2, not day 1', async () => {
    seed({
      users: [user('a'), user('b'), user('c')],
      xp_events: [
        xp('a', '2026-12-02T03:00:00Z'),
        xp('b', '2026-12-03T03:00:00Z'),
        // Day 8 is outside "within 7 days".
        xp('c', '2026-12-09T03:00:00Z'),
      ],
    })
    const { returns } = await FunnelService.getActivationFunnel()
    expect(returns.returnedDay1).toBe(1)
    expect(returns.returnedDay7).toBe(2)
  })

  it('does not keep a failed read, and can be refreshed by an admin', async () => {
    const { entries, calls } = await installDataCacheFake()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    seed({ users: [user('a')] })
    db.failing.set('xp_events', { message: 'timeout' })
    expect((await FunnelService.getActivationFunnel()).failed).toBe(true)
    expect(entries.size).toBe(0)

    db.failing.clear()
    const healthy = await FunnelService.getActivationFunnel()
    expect(healthy.failed).toBeUndefined()
    expect(healthy.registered).toBe(1)
    expect(calls[0].options.tags?.every((tag) => (REVALIDATABLE_ADMIN_TAGS as readonly string[]).includes(tag))).toBe(true)
  })
})
