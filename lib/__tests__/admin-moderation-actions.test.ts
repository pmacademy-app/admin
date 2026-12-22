import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getCapstoneForModule } from '@/config/capstones'
import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

/**
 * SYS-11, SYS-12, SYS-18: moderation actions updated a row by id alone. Two admins (or a double
 * click) could both succeed, an id that did not exist was reported as saved, and any text was
 * accepted as a status. Every action now changes the row it was shown, once, or says why not.
 */

const { state, logAdminAction, revalidateLearner, dispatch, createInAppNotification } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  logAdminAction: vi.fn(async (...args: unknown[]) => args.length > 0),
  revalidateLearner: vi.fn(async (input: { paths?: string[] }): Promise<string> => (input ? 'sent' : 'skipped')),
  dispatch: vi.fn(async (event: { type?: string }) => ({ delivered: Boolean(event) })),
  createInAppNotification: vi.fn(async (params: { idempotencyKey?: string }) => ({ ok: Boolean(params) })),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction,
  logAdminActionStrict: logAdminAction,
}))
vi.mock('@/lib/learner-revalidate', () => ({ revalidateLearner }))
vi.mock('@/lib/events/product-events', () => ({ trackProductEvent: vi.fn(async () => {}) }))
vi.mock('@/lib/notifications/dispatcher', () => ({ globalNotificationDispatcher: { dispatch } }))
vi.mock('@/lib/notifications/events/connectors', () => ({ initializeNotificationConnectors: vi.fn() }))
vi.mock('@/lib/notifications/in-app/service', () => ({ createInAppNotification }))
vi.mock('@/lib/admin/route-failure', () => ({ logAdminRouteFailure: vi.fn(async () => {}) }))

import { POST as reviewCapstone } from '@/app/api/admin/capstones/[id]/review/route'
import { PATCH as changeFeedback } from '@/app/api/admin/feedback/[id]/route'
import { PATCH as reviewFellow } from '@/app/api/admin/fellow-requests/[id]/route'
import { logAdminRouteFailure } from '@/lib/admin/route-failure'
import { AdminConsoleService } from '@/lib/admin/service'

const ID = '11111111-1111-4111-8111-111111111111'
const MISSING = '22222222-2222-4222-8222-222222222222'
const MODULE = 'foundations'
const SUBMITTED = '2026-12-20T10:00:00+00:00'

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>

async function call(handler: unknown, method: string, id: string, body: unknown) {
  const response = await (handler as Handler)(
    new Request(`http://localhost:3000/api/admin/x/${id}`, {
      method,
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const learner = (over: FakeRow = {}): FakeRow => ({
  id: 'learner-1',
  username: 'jane',
  name: 'Jane',
  email: 'jane@example.com',
  is_portfolio_public: true,
  is_fellow: false,
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  state.db = new CappedDb({ users: [learner()] })
})

describe('capstone review', () => {
  const scores = Object.fromEntries((getCapstoneForModule(MODULE)?.requirements ?? []).map((r) => [r.id, 2]))
  const approve = { action: 'approve', scores }
  const row = () => state.db.tables.capstone_submissions[0]

  beforeEach(() => {
    state.db.tables.capstone_submissions = [
      {
        id: ID,
        user_id: 'learner-1',
        module_slug: MODULE,
        status: 'submitted',
        is_public: false,
        submitted_at: SUBMITTED,
        reviewed_at: null,
        reviewed_by: null,
        revision_count: 0,
        review_history: null,
        review_scores: null,
        review_feedback: null,
      },
    ]
  })

  it('publishes once when two admins approve at the same moment', async () => {
    const results = await Promise.all([
      call(reviewCapstone, 'POST', ID, approve),
      call(reviewCapstone, 'POST', ID, { action: 'reject', scores, feedback: 'Add the metrics.' }),
    ])

    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect(row().review_history).toHaveLength(1)
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(logAdminAction).toHaveBeenCalledTimes(1)
    const loser = results.find((r) => r.status === 409)
    expect(loser?.body).toMatchObject({ success: false, code: 'CONFLICT', current: { status: 'reviewed' } })
  })

  it('does not review a version the admin has not seen', async () => {
    row().submitted_at = '2026-12-22T09:00:00+00:00'

    const result = await call(reviewCapstone, 'POST', ID, { ...approve, expectedSubmittedAt: SUBMITTED })

    expect(result.status).toBe(409)
    expect(result.body.current).toEqual({
      status: 'submitted',
      isPublic: false,
      submittedAt: '2026-12-22T09:00:00+00:00',
      reviewedAt: null,
    })
    expect(row().status).toBe('submitted')
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('still allows a second review of a reviewed capstone', async () => {
    await call(reviewCapstone, 'POST', ID, { action: 'reject', scores, feedback: 'Add the metrics.' })
    const firstReviewedAt = row().reviewed_at

    const result = await call(reviewCapstone, 'POST', ID, { ...approve, expectedSubmittedAt: SUBMITTED })

    expect(result).toMatchObject({ status: 200, body: { success: true, isPublic: true, learnerCachePurged: true } })
    expect(row()).toMatchObject({ is_public: true, reviewed_at: firstReviewedAt })
    expect(row().review_history).toHaveLength(2)
  })

  it('says when the learner site did not refresh', async () => {
    revalidateLearner.mockResolvedValueOnce('failed')
    const result = await call(reviewCapstone, 'POST', ID, approve)
    expect(result).toMatchObject({ status: 200, body: { learnerCachePurged: false } })
  })

  it('answers 404 for a capstone that is gone and 400 for an id that is not one', async () => {
    expect((await call(reviewCapstone, 'POST', MISSING, approve)).status).toBe(404)
    expect((await call(reviewCapstone, 'POST', 'c1', approve)).status).toBe(400)
  })

  it('answers 500, not 404, when the capstone cannot be read', async () => {
    state.db.failing.set('capstone_submissions', { message: 'timeout' })
    expect((await call(reviewCapstone, 'POST', ID, approve)).status).toBe(500)
  })

  it('keeps the scores and the feedback with the review', async () => {
    const result = await call(reviewCapstone, 'POST', ID, { action: 'request_changes', scores, feedback: 'Add the metrics.' })
    expect(result.body.feedbackStored).toBe(true)
    expect(row()).toMatchObject({ review_scores: scores, review_feedback: 'Add the metrics.', review_history: [{ action: 'request_changes' }] })
  })

  /** Makes every update of the table fail the way `error` says, and leaves reads working. */
  function failUpdates(error: (payload: Record<string, unknown>) => { code?: string; message: string } | null) {
    const from = state.db.from.bind(state.db)
    vi.spyOn(state.db, 'from').mockImplementation((table: string) => {
      const query = from(table)
      const update = query.update.bind(query)
      query.update = (payload: unknown) => {
        const refused = table === 'capstone_submissions' ? error(payload as Record<string, unknown>) : null
        if (refused) state.db.failing.set(table, refused)
        else state.db.failing.delete(table)
        return update(payload)
      }
      return query
    })
  }

  it('records an incident when the review cannot be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    failUpdates(() => ({ code: '57014', message: 'statement timeout' }))

    expect((await call(reviewCapstone, 'POST', ID, approve)).status).toBe(500)

    expect(logAdminRouteFailure).toHaveBeenCalledTimes(1)
    const incident = vi.mocked(logAdminRouteFailure).mock.calls[0][0]
    expect(incident.operation).toBe('admin.capstones.review')
    expect(String(incident.error)).toContain('statement timeout')
    expect(dispatch).not.toHaveBeenCalled()
  })

  // The four columns come with a migration that a database may not have yet.
  describe('without the columns for scores, feedback and history', () => {
    const FEEDBACK_COLUMNS = ['revision_count', 'review_history', 'review_scores', 'review_feedback']
    const failedReads = () =>
      state.db.queriesFor('capstone_submissions').filter((query) => query.columns.includes('review_history')).length
    // Each test starts long after the one before, so nothing is remembered from it.
    let now = Date.parse('2027-01-01T00:00:00Z')

    beforeEach(() => {
      now += 24 * 60 * 60_000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      for (const column of FEEDBACK_COLUMNS) delete row()[column]
    })
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it.each([
      ['approve', true],
      ['request_changes', false],
    ])('saves %s and says the feedback was not stored', async (action, isPublic) => {
      const result = await call(reviewCapstone, 'POST', ID, { action, scores, feedback: 'Add the metrics.' })

      expect(result).toMatchObject({ status: 200, body: { success: true, isPublic, feedbackStored: false } })
      expect(row()).toMatchObject({ status: 'reviewed', is_public: isPublic, reviewed_by: 'admin-1' })
      for (const column of FEEDBACK_COLUMNS) expect(row()).not.toHaveProperty(column)
      // The learner still gets the feedback in the notice.
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ id: `capstone-reviewed-${ID}`, payload: expect.objectContaining({ feedback: 'Add the metrics.' }) })
      )
      expect(logAdminRouteFailure).not.toHaveBeenCalled()
    })

    it('asks for the columns again after a few minutes, not on every review', async () => {
      await call(reviewCapstone, 'POST', ID, approve)
      now += 60_000
      await call(reviewCapstone, 'POST', ID, { action: 'reject', scores, feedback: 'Add the metrics.' })
      expect(failedReads()).toBe(1)

      // The migration has been applied in the meantime.
      Object.assign(row(), { revision_count: 0, review_history: null, review_scores: null, review_feedback: null })
      now += 10 * 60_000
      const result = await call(reviewCapstone, 'POST', ID, approve)

      expect(result.body.feedbackStored).toBe(true)
      expect(row().review_history).toHaveLength(1)
    })

    it('copes when only the API has not noticed the new columns yet', async () => {
      Object.assign(row(), { revision_count: 0, review_history: null, review_scores: null, review_feedback: null })
      failUpdates((payload) =>
        'review_scores' in payload
          ? { code: 'PGRST204', message: "Could not find the 'review_feedback' column of 'capstone_submissions' in the schema cache" }
          : null
      )

      const result = await call(reviewCapstone, 'POST', ID, approve)

      expect(result).toMatchObject({ status: 200, body: { isPublic: true, feedbackStored: false } })
      expect(row()).toMatchObject({ status: 'reviewed', review_scores: null })
      expect(dispatch).toHaveBeenCalledTimes(1)
    })
  })
})

describe('Fellow request review', () => {
  const row = () => state.db.tables.fellow_requests[0]
  const user = () => state.db.tables.users[0]

  beforeEach(() => {
    state.db.tables.fellow_requests = [
      { id: ID, user_id: 'learner-1', status: 'pending', reviewed_by: null, reviewed_at: null, rejection_reason: null },
    ]
  })

  it('lets one of two opposite decisions win', async () => {
    const results = await Promise.all([
      call(reviewFellow, 'PATCH', ID, { decision: 'rejected', rejectionReason: 'Not yet.' }),
      call(reviewFellow, 'PATCH', ID, { decision: 'approved' }),
    ])

    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect(user().is_fellow).toBe(row().status === 'approved')
    expect(logAdminAction).toHaveBeenCalledTimes(1)
  })

  it('does not make a learner a Fellow after the request was rejected', async () => {
    row().status = 'rejected'
    const result = await call(reviewFellow, 'PATCH', ID, { decision: 'approved' })
    expect(result).toMatchObject({ status: 409, body: { code: 'CONFLICT', current: { status: 'rejected' } } })
    expect(user().is_fellow).toBe(false)
  })

  it('puts the request back in the queue when Fellow status could not be granted', async () => {
    const grant = vi.spyOn(AdminConsoleService, 'toggleUserFellowStatus').mockResolvedValueOnce(false)
    const result = await call(reviewFellow, 'PATCH', ID, { decision: 'approved' })
    grant.mockRestore()

    expect(result.status).toBe(500)
    expect(row()).toMatchObject({ status: 'pending', reviewed_by: null, reviewed_at: null })
    expect(logAdminAction.mock.calls.map((call) => call[2])).toEqual(['fellow_request_approved', 'fellow_request_undone'])
  })

  it.each(['approved', 'rejected'])('does nothing that could not be recorded: %s', async (decision) => {
    logAdminAction.mockResolvedValueOnce(false)
    const result = await call(reviewFellow, 'PATCH', ID, { decision })
    expect(result).toMatchObject({ status: 503, body: { code: 'AUDIT_FAILED' } })
    expect(row()).toMatchObject({ status: 'pending', reviewed_at: null })
    expect(user().is_fellow).toBe(false)
    expect(createInAppNotification).not.toHaveBeenCalled()
  })

  it('explains a private portfolio and leaves the request waiting', async () => {
    user().is_portfolio_public = false
    const result = await call(reviewFellow, 'PATCH', ID, { decision: 'approved' })
    expect(result).toMatchObject({ status: 409, body: { code: 'PORTFOLIO_PRIVATE' } })
    expect(row().status).toBe('pending')
  })

  it('tells the learner about a rejection with a key that stops a second notice', async () => {
    const result = await call(reviewFellow, 'PATCH', ID, { decision: 'rejected', rejectionReason: ' Not yet. ' })
    expect(result).toEqual({ status: 200, body: { success: true, status: 'rejected' } })
    expect(row().rejection_reason).toBe('Not yet.')
    expect(createInAppNotification).toHaveBeenCalledTimes(1)
    expect(createInAppNotification.mock.calls[0][0]).toMatchObject({
      idempotencyKey: `fellow-request-rejected-${ID}`,
      body: 'Your PM Fellow request was not approved: Not yet.',
    })
  })

  it('answers 404, 400 and 500 for a missing request, a bad decision and a failed read', async () => {
    expect((await call(reviewFellow, 'PATCH', MISSING, { decision: 'approved' })).status).toBe(404)
    expect((await call(reviewFellow, 'PATCH', ID, { decision: 'maybe' })).status).toBe(400)
    expect((await call(reviewFellow, 'PATCH', 'r1', { decision: 'approved' })).status).toBe(400)
    state.db.failing.set('fellow_requests', { message: 'timeout' })
    expect((await call(reviewFellow, 'PATCH', ID, { decision: 'approved' })).status).toBe(500)
  })
})

describe('testimonials and feedback', () => {
  const testimonial = () => state.db.tables.testimonials[0]

  beforeEach(() => {
    state.db.tables.testimonials = [
      { id: ID, content: 'Great', status: 'pending', is_published: false, reviewed_by: null, reviewed_at: null },
    ]
    state.db.tables.user_feedback = [{ id: ID, content: 'A bug', status: 'new' }]
  })

  it('returns the saved state of a testimonial', async () => {
    expect(await call(changeFeedback, 'PATCH', ID, { action: 'publish' })).toEqual({
      status: 200,
      body: { success: true, status: 'approved', isPublished: true, learnerCachePurged: true },
    })
    await call(changeFeedback, 'PATCH', ID, { action: 'edit', updatedContent: ' Really great ' })
    expect(testimonial()).toMatchObject({ content: 'Really great', status: 'approved', is_published: true })
  })

  it('reports an item that no longer exists instead of success', async () => {
    const results = await Promise.all([
      call(changeFeedback, 'PATCH', MISSING, { action: 'publish' }),
      call(changeFeedback, 'PATCH', MISSING, { action: 'update_status', status: 'resolved' }),
    ])
    expect(results.map((r) => r.status)).toEqual([404, 404])
    expect(logAdminAction).not.toHaveBeenCalled()
    expect(revalidateLearner).not.toHaveBeenCalled()
  })

  it('accepts only the statuses and actions the panel has', async () => {
    const refused = [
      { action: 'update_status', status: 'whatever' },
      { action: 'update_status' },
      { action: 'delete' },
      { action: 'edit' },
      { action: 'edit', updatedContent: '   ' },
      { action: 'publish', is_published: true },
    ]
    for (const body of refused) {
      expect((await call(changeFeedback, 'PATCH', ID, body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(state.db.tables.user_feedback[0].status).toBe('new')

    expect(await call(changeFeedback, 'PATCH', ID, { action: 'update_status', status: 'planned' })).toEqual({
      status: 200,
      body: { success: true, newStatus: 'planned' },
    })
  })

  it('reports a failed write', async () => {
    state.db.failing.set('testimonials', { message: 'timeout' })
    expect((await call(changeFeedback, 'PATCH', ID, { action: 'approve' })).status).toBe(500)
    expect(logAdminAction).not.toHaveBeenCalled()
  })
})
