import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

/** Changing many items at once touches only the rows that are still as the admin saw them. */

const { state, logAdminAction, revalidateLearner } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  logAdminAction: vi.fn(async (...args: unknown[]) => args.length > 0),
  revalidateLearner: vi.fn(async () => 'sent'),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction,
  logAdminActionStrict: logAdminAction,
}))
vi.mock('@/lib/learner-revalidate', () => ({ revalidateLearner }))
vi.mock('@/lib/admin/route-failure', () => ({ logAdminRouteFailure: vi.fn(async () => {}) }))

import { POST as bulkContact } from '@/app/api/admin/contact/bulk/route'
import { POST as bulkFeedback } from '@/app/api/admin/feedback/bulk/route'

const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`

async function call(handler: unknown, body: unknown) {
  const response = await (handler as (request: Request, context: object) => Promise<Response>)(
    new Request('http://localhost:3000/api/admin/x/bulk', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const statuses = (table: string) => state.db.tables[table].map((row: FakeRow) => row.status)

beforeEach(() => {
  vi.clearAllMocks()
  state.db = new CappedDb({
    user_feedback: [
      { id: id(1), status: 'new' },
      { id: id(2), status: 'planned' },
      { id: id(3), status: 'resolved' },
    ],
    contact_messages: [
      { id: id(1), status: 'new' },
      { id: id(2), status: 'replied' },
      // A status the console does not know is shown as new.
      { id: id(3), status: 'read' },
    ],
    testimonials: [
      { id: id(1), status: 'pending', is_published: false },
      { id: id(2), status: 'approved', is_published: true },
    ],
  })
})

describe('POST /api/admin/feedback/bulk', () => {
  const body = {
    action: 'update_status',
    status: 'dismissed',
    items: [
      { id: id(1), expectedStatus: 'new' },
      { id: id(2), expectedStatus: 'planned' },
      // Someone resolved it since the list was loaded.
      { id: id(3), expectedStatus: 'new' },
    ],
  }

  it('changes what is still as seen, leaves the rest and says so', async () => {
    const result = await call(bulkFeedback, body)
    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ changed: [id(1), id(2)], left: [id(3)], failed: [] })
    expect(result.body.message).toBe('2 changed. 1 was changed by someone else and left alone.')
    expect(statuses('user_feedback')).toEqual(['dismissed', 'dismissed', 'resolved'])
    expect(logAdminAction).toHaveBeenCalledTimes(1)
    expect(logAdminAction).toHaveBeenCalledWith(
      'admin-1',
      'admin@example.com',
      'feedback_status_dismissed',
      'feedback',
      undefined,
      { count: 2, ids: [id(1), id(2)] }
    )
  })

  it('counts an id once and records nothing when nothing changed', async () => {
    const item = { id: id(3), expectedStatus: 'new' }
    const result = await call(bulkFeedback, { ...body, items: [item, item] })
    expect(result.body).toMatchObject({ changed: [], left: [id(3)] })
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it.each([
    ['no items', { ...body, items: [] }],
    ['too many', { ...body, items: Array.from({ length: 101 }, (_, n) => ({ id: id(n), expectedStatus: 'new' })) }],
    ['a bad id', { ...body, items: [{ id: 'x', expectedStatus: 'new' }] }],
    ['an unknown status', { ...body, status: 'archived' }],
  ])('refuses %s', async (_, bad) => {
    expect((await call(bulkFeedback, bad)).status).toBe(400)
    expect(statuses('user_feedback')).toEqual(['new', 'planned', 'resolved'])
  })

  it('rejects testimonials, also off the website, and tells the website once', async () => {
    const result = await call(bulkFeedback, {
      action: 'reject',
      items: [
        { id: id(1), expectedStatus: 'pending', expectedIsPublished: false },
        { id: id(2), expectedStatus: 'approved', expectedIsPublished: true },
      ],
    })
    expect(result.body.message).toBe('2 rejected.')
    expect(state.db.tables.testimonials).toMatchObject([
      { status: 'rejected', is_published: false, reviewed_by: 'admin-1' },
      { status: 'rejected', is_published: false },
    ])
    expect(revalidateLearner).toHaveBeenCalledTimes(1)
    expect(logAdminAction).toHaveBeenCalledTimes(1)
  })

  it('cannot approve or publish testimonials in bulk', async () => {
    for (const action of ['approve', 'publish']) {
      const result = await call(bulkFeedback, {
        action,
        items: [{ id: id(1), expectedStatus: 'pending', expectedIsPublished: false }],
      })
      expect(result.status).toBe(400)
    }
  })
})

describe('POST /api/admin/contact/bulk', () => {
  it('changes what is still as seen and leaves what another admin changed', async () => {
    const result = await call(bulkContact, {
      status: 'archived',
      items: [
        { id: id(1), expectedStatus: 'new' },
        { id: id(2), expectedStatus: 'new' },
        { id: id(3), expectedStatus: 'new' },
      ],
    })
    expect(result.body).toMatchObject({ changed: [id(1), id(3)], left: [id(2)] })
    expect(statuses('contact_messages')).toEqual(['archived', 'replied', 'archived'])
    expect(logAdminAction).toHaveBeenCalledWith(
      'admin-1',
      'admin@example.com',
      'contact_message_archived',
      'contact_message',
      undefined,
      { count: 2, ids: [id(1), id(3)] }
    )
  })
})
