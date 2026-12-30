import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb } from './helpers/capped-db-fake'

/**
 * A moderation list is read in two steps: the rows, then who they belong to. When only the second
 * step failed, the gaps were shown as facts: "Deleted account", "Portfolio is private", 0 capstones.
 */

const { state } = vi.hoisted(() => ({ state: { db: null as unknown as CappedDb } }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn(), revalidatePath: vi.fn() }))

const { FeedbackAdminService } = await import('@/lib/admin/feedback-service')
const { FellowRequestAdminService } = await import('@/lib/admin/fellow-request-service')
const { ModerationService } = await import('@/lib/admin/moderation-service')

const CAPSTONE = '11111111-1111-4111-8111-111111111111'
const DAY = '2026-12-20T10:00:00+00:00'

const jane = {
  id: 'u-jane',
  name: 'Jane',
  username: 'jane',
  email: 'jane@example.test',
  bio: 'PM',
  avatar_url: null,
  linkedin_url: null,
  github_url: null,
  website_url: null,
  is_portfolio_public: true,
  is_fellow: true,
  created_at: DAY,
}
const feedbackRow = (id: string, user_id: string | null) => ({
  id,
  user_id,
  category: 'bug',
  source_event: 'x',
  content: 'c',
  rating: null,
  status: 'new',
  created_at: DAY,
  lesson_id: null,
  tags: null,
  page_url: null,
})
const testimonialRow = (id: string, over: object = {}) => ({
  id,
  user_id: jane.id,
  author_name: null,
  source_event: 'x',
  content: 'c',
  status: 'pending',
  is_published: false,
  reviewed_by: null,
  reviewed_at: null,
  created_at: DAY,
  ...over,
})

const breakTable = (table: string) => state.db.failing.set(table, { message: 'timeout' })

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  state.db = new CappedDb({
    users: [jane],
    capstone_submissions: [
      {
        id: CAPSTONE,
        user_id: jane.id,
        module_slug: 'foundations',
        brief_version: 1,
        content: 'one two',
        status: 'submitted',
        is_public: true,
        submitted_at: DAY,
        reviewed_at: null,
      },
    ],
    user_feedback: [feedbackRow('f1', jane.id), feedbackRow('f2', 'u-gone'), feedbackRow('f3', null)],
    testimonials: [testimonialRow('t1'), testimonialRow('t2', { author_name: 'Ada' })],
    fellow_requests: [
      {
        id: 'r1',
        user_id: jane.id,
        status: 'pending',
        requested_at: DAY,
        reviewed_by: null,
        reviewed_at: null,
        rejection_reason: null,
      },
    ],
    admin_audit_logs: [],
    in_app_notifications: [],
  })
})

const byId = <T extends { id: string }>(items: T[], id: string) => items.find((item) => item.id === id)

describe('private feedback', () => {
  const read = async () => (await FeedbackAdminService.getPrivateFeedbackPage()).items

  it('says a sender is deleted only when the lookup worked', async () => {
    const items = await read()
    expect(byId(items, 'f1')).toMatchObject({ authorName: 'Jane', userExists: true, authorLookupFailed: false })
    expect(byId(items, 'f2')).toMatchObject({ authorName: 'Deleted Learner', userExists: false, authorLookupFailed: false })
  })

  it('keeps the feedback and marks the sender as unknown when the lookup failed', async () => {
    breakTable('users')
    const items = await read()
    for (const id of ['f1', 'f2']) {
      expect(byId(items, id)).toMatchObject({ authorName: 'Learner', authorEmail: null, userExists: true, authorLookupFailed: true })
    }
    // Nobody was looked up for this one.
    expect(byId(items, 'f3')).toMatchObject({ authorName: 'Anonymous Learner', userExists: false, authorLookupFailed: false })
  })
})

it('marks the author of a testimonial as unknown, unless the testimonial carries the name', async () => {
  breakTable('users')
  const { items, failed } = await FeedbackAdminService.getModerationQueuePage()
  expect(failed).toBe(false)
  expect(byId(items, 't1')).toMatchObject({ authorName: 'Learner', authorLookupFailed: true })
  expect(byId(items, 't2')).toMatchObject({ authorName: 'Ada', authorLookupFailed: false })
})

describe('capstones', () => {
  it('marks the learner as unknown in the list and in the drawer', async () => {
    breakTable('users')
    const { items } = await ModerationService.getCapstonesPage({ status: 'submitted' })
    expect(items).toEqual([expect.objectContaining({ learnerName: 'Learner', username: null, publicPath: null, learnerLookupFailed: true })])
    const { capstone } = await ModerationService.getCapstoneById(CAPSTONE)
    expect(capstone).toMatchObject({ content: 'one two', learnerLookupFailed: true })
  })

  it('does not when the lookup worked', async () => {
    const { items } = await ModerationService.getCapstonesPage({ status: 'submitted' })
    expect(items[0]).toMatchObject({ learnerName: 'Jane', learnerLookupFailed: false })
  })
})

it('marks a capstone count that could not be read', async () => {
  const read = async () => (await ModerationService.getPortfoliosPage({ status: 'all' })).items[0]
  expect(await read()).toMatchObject({ capstoneCount: 1, capstoneCountFailed: false })
  breakTable('capstone_submissions')
  expect(await read()).toMatchObject({ learnerName: 'Jane', capstoneCountFailed: true })
})

describe('Fellow requests', () => {
  const read = async () => (await FellowRequestAdminService.getQueuePage()).items[0]

  it('has the facts when both lookups worked', async () => {
    expect(await read()).toMatchObject({ isPortfolioPublic: true, isFellow: true, readinessCompletedCount: expect.any(Number), lookupFailed: false })
  })

  it('does not call a portfolio private when the person could not be read', async () => {
    breakTable('users')
    expect(await read()).toMatchObject({
      userName: 'Learner',
      isPortfolioPublic: null,
      isFellow: null,
      isEligible: null,
      readinessCompletedCount: null,
      lookupFailed: true,
    })
  })

  it('leaves only the requirements unknown when the capstones could not be read', async () => {
    breakTable('capstone_submissions')
    expect(await read()).toMatchObject({
      userName: 'Jane',
      isPortfolioPublic: true,
      isFellow: true,
      isEligible: null,
      readinessCompletedCount: null,
      lookupFailed: true,
    })
  })
})
