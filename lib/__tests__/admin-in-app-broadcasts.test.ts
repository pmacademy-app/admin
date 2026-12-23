/** In-app notifications: one per person, honest counts, and nothing due that cannot be sent. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'

const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))

const { InAppManagerService } = await import('@/lib/admin/in-app-manager-service')
const { updateInAppSchema } = await import('@/lib/admin/in-app-schemas')

const ID = uuid(1)
const TOMORROW = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
let db: CommsDb

const person = (n: number): Row => ({
  id: uuid(1000 + n),
  email: `person${n}@example.com`,
  name: `Person ${n}`,
  created_at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
})

const broadcast = (changes: Row = {}): Row => ({
  id: ID,
  title: 'New lesson',
  body: 'Read it today.',
  category: 'announcement',
  priority: 5,
  action_url: '/academy',
  audience: 'all',
  target_user_id: null,
  target_cohort_id: null,
  recipient_filters: {},
  status: 'draft',
  scheduled_at: null,
  sent_at: null,
  expires_at: null,
  total_targeted: 0,
  total_delivered: 0,
  total_read: 0,
  created_by: null,
  idempotency_key: 'first',
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: new Date().toISOString(),
  ...changes,
})

const row = () => db.tables.in_app_broadcasts[0]
const inbox = () => (db.tables.in_app_notifications ??= [])
const inboxRow = (broadcastId: string, n: number, isRead: boolean): Row => ({
  id: uuid(50_000 + n),
  user_id: uuid(1000 + n),
  idempotency_key: `inapp-${broadcastId}-${uuid(1000 + n)}`,
  is_read: isRead,
  title: 'New lesson',
})
const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a refusal')
    },
    (err: { status: number; code: string; message: string; extra?: Record<string, unknown> }) => err
  )

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  // The writer does nothing without these two. No request is made: the client is the fake above.
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = new CommsDb({
    users: Array.from({ length: 25 }, (_, i) => person(i + 1)),
    in_app_broadcasts: [broadcast()],
    in_app_notifications: [],
  })
  state.db = db
})

describe('sending now', () => {
  it('writes one notification per person and reports the real numbers', async () => {
    const result = await InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })
    expect(result).toMatchObject({ success: true, status: 'completed', isComplete: true, targeted: 25, delivered: 25, failed: 0 })
    expect(new Set(inbox().map((item) => item.user_id)).size).toBe(25)
    expect(row()).toMatchObject({ status: 'completed', total_targeted: 25, total_delivered: 25 })
  })

  it('continues after a run that was cut off, without writing to anyone twice', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'sending', total_targeted: 25 })]
    db.tables.in_app_notifications = [1, 2, 3].map((n) => inboxRow(ID, n, false))
    const result = await InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })
    expect(result).toMatchObject({ delivered: 25, isComplete: true })
    expect(inbox()).toHaveLength(25)
  })

  it('stops and gives the new number when more people match than the admin saw', async () => {
    expect(await refusal(InAppManagerService.executeBroadcast(ID, { expectedCount: 20 }))).toMatchObject({
      status: 409,
      code: 'AUDIENCE_CHANGED',
      extra: { currentCount: 25 },
    })
    expect(inbox()).toHaveLength(0)
    expect(row().status).toBe('draft')
  })

  it('counts people who turned in-app notifications off as skipped', async () => {
    db.tables.user_notification_preferences = [{ user_id: uuid(1001), all_in_app: false }]
    const result = await InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })
    expect(result).toMatchObject({ delivered: 24, skipped: 1, failed: 0, isComplete: true })
  })

  it('writes to nobody when those settings cannot be read', async () => {
    db.fail('user_notification_preferences')
    await expect(InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })).rejects.toThrow()
    expect(inbox()).toHaveLength(0)
  })

  it('reports a failure when nothing could be written', async () => {
    db.fail('in_app_notifications', 'insert')
    expect(await refusal(InAppManagerService.executeBroadcast(ID, { expectedCount: 25 }))).toMatchObject({
      status: 503,
      code: 'SEND_FAILED',
      extra: { delivered: 0, failed: 25 },
    })
    expect(row().status).toBe('sending')
  })

  it('does not turn a cancel during the send back into completed', async () => {
    let writes = 0
    db.beforeQuery = ({ table, op }) => {
      if (table === 'in_app_notifications' && op === 'insert' && ++writes === 1) row().status = 'cancelled'
    }
    db.tables.users = Array.from({ length: 120 }, (_, i) => person(i + 1))
    const result = await InAppManagerService.executeBroadcast(ID, { expectedCount: 120 })
    expect(result).toMatchObject({ status: 'cancelled', isComplete: false, delivered: inbox().length })
    expect(row().status).toBe('cancelled')
    expect(inbox().length).toBeLessThan(120)
  })

  it.each([0, 1, 40])('tells the truth to both of two people who send it at once (%i steps apart)', async (steps) => {
    const first = InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })
    for (let i = 0; i < steps; i++) await Promise.resolve()
    const answers = await Promise.allSettled([first, InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })])
    expect(inbox()).toHaveLength(25)
    expect(row()).toMatchObject({ status: 'completed', total_delivered: 25 })
    for (const answer of answers) {
      if (answer.status === 'fulfilled') expect(answer.value).toMatchObject({ status: 'completed', delivered: 25, failed: 0, remaining: 0 })
      else expect(answer.reason).toMatchObject({ status: 409, code: 'INVALID_STATUS' })
    }
  })

  it('does not call a second click on a running send cancelled', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'sending' })]
    let other: Promise<unknown> | undefined
    db.beforeQuery = ({ table, op }) => {
      if (table === 'in_app_notifications' && op === 'insert') other ??= InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })
    }
    const mine = await InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })
    expect([mine, await other]).toEqual([
      expect.objectContaining({ status: 'completed', isComplete: true, delivered: 25, notice: 'Delivered to 25 people.' }),
      expect.objectContaining({ status: 'completed', isComplete: true, delivered: 25, notice: 'Delivered to 25 people.' }),
    ])
    expect(inbox()).toHaveLength(25)
    expect(row()).toMatchObject({ status: 'completed', total_delivered: 25 })
  })

  it('counts a copy that someone else wrote first as delivered', async () => {
    let raced = false
    db.beforeQuery = ({ table, op, payload }) => {
      if (table !== 'in_app_notifications' || op !== 'insert' || raced) return
      raced = true
      inbox().push({ id: uuid(60_000), ...(payload as Row) })
    }
    expect(await InAppManagerService.executeBroadcast(ID, { expectedCount: 25 })).toMatchObject({
      status: 'completed',
      delivered: 25,
      failed: 0,
    })
    expect(inbox()).toHaveLength(25)
  })

  it('refuses text that changed after the admin saw it', async () => {
    const seen = String(row().updated_at)
    Object.assign(row(), { title: 'Something else', updated_at: new Date(Date.parse(seen) + 1000).toISOString() })
    expect(await refusal(InAppManagerService.executeBroadcast(ID, { expectedCount: 25, expectedUpdatedAt: seen }))).toMatchObject({
      status: 409,
      code: 'CONTENT_CHANGED',
    })
    expect(inbox()).toHaveLength(0)
  })

  it('does not send text that was edited while the audience was being counted', async () => {
    db.beforeQuery = ({ table, op }) => {
      if (table === 'users' && op === 'select') Object.assign(row(), { title: 'Edited', updated_at: '2099-01-01T00:00:00.000Z' })
    }
    expect(await refusal(InAppManagerService.executeBroadcast(ID, { expectedCount: 25 }))).toMatchObject({ code: 'INVALID_STATUS' })
    expect(inbox()).toHaveLength(0)
  })

  it('asks before continuing something older than 48 hours', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'sending', updated_at: '2026-01-01T00:00:00.000Z' })]
    expect(await refusal(InAppManagerService.executeBroadcast(ID, { expectedCount: 25 }))).toMatchObject({ code: 'STALE_BROADCAST' })
    expect(await InAppManagerService.executeBroadcast(ID, { expectedCount: 25, confirmStale: true })).toMatchObject({ delivered: 25 })
  })

  it('refuses what is already over', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'completed' })]
    expect(await refusal(InAppManagerService.executeBroadcast(ID, { expectedCount: 25 }))).toMatchObject({ status: 409, code: 'INVALID_STATUS' })
  })
})

describe('who gets it', () => {
  it('fails instead of saying nobody is in a cohort it could not read', async () => {
    db.fail('cohort_members')
    await expect(
      InAppManagerService.resolveRecipients({ audience: 'cohort', targetCohortId: uuid(7), targetUserId: null, recipientFilters: {} })
    ).rejects.toThrow('cohort_members is unavailable')
  })

  it('finds nobody for an account that does not exist', async () => {
    const target = { audience: 'individual' as const, targetCohortId: null, recipientFilters: {} }
    expect(await InAppManagerService.resolveRecipients({ ...target, targetUserId: uuid(1001) })).toEqual([uuid(1001)])
    expect(await InAppManagerService.resolveRecipients({ ...target, targetUserId: uuid(4) })).toEqual([])
  })
})

describe('creating', () => {
  const input = { title: 'Hello', body: 'World', audience: 'all' as const, createdBy: uuid(5) }

  it('returns the first one when the same request is sent twice', async () => {
    const first = await InAppManagerService.createBroadcast({ ...input, expectedCount: 25 })
    const second = await InAppManagerService.createBroadcast({ ...input, expectedCount: 25 })
    expect(second.id).toBe(first.id)
    expect(db.tables.in_app_broadcasts).toHaveLength(2)
  })

  it('finds the one another admin made, whatever the clock says', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T10:09:59.500Z') })
    const first = await InAppManagerService.createBroadcast(input)
    vi.setSystemTime(new Date('2026-12-10T10:10:01.000Z'))
    expect((await InAppManagerService.createBroadcast({ ...input, createdBy: uuid(6) })).id).toBe(first.id)
    vi.setSystemTime(new Date('2026-12-10T10:21:00.000Z'))
    expect((await InAppManagerService.createBroadcast(input)).id).not.toBe(first.id)
    vi.useRealTimers()
  })

  it('makes one of two identical requests at the same moment', async () => {
    const [first, second] = await Promise.all([
      InAppManagerService.createBroadcast(input),
      InAppManagerService.createBroadcast({ ...input, createdBy: uuid(6) }),
    ])
    expect(second.id).toBe(first.id)
    expect(db.tables.in_app_broadcasts).toHaveLength(2)
  })

  it('makes a new one when the first was cancelled', async () => {
    const first = await InAppManagerService.createBroadcast(input)
    db.tables.in_app_broadcasts[1].status = 'cancelled'
    expect((await InAppManagerService.createBroadcast(input)).id).not.toBe(first.id)
  })

  it('refuses to schedule for more than 200 people, because the learner site cannot finish that', async () => {
    db.tables.users = Array.from({ length: 201 }, (_, i) => person(i + 1))
    expect(await refusal(InAppManagerService.createBroadcast({ ...input, scheduledAt: TOMORROW }))).toMatchObject({
      status: 409,
      code: 'AUDIENCE_TOO_LARGE',
      extra: { currentCount: 201, limit: 200 },
    })
    expect(db.tables.in_app_broadcasts).toHaveLength(1)
  })

  it('refuses a time in the past', async () => {
    expect(await refusal(InAppManagerService.createBroadcast({ ...input, scheduledAt: '2026-01-01T00:00:00.000Z' }))).toMatchObject({ status: 400 })
  })
})

describe('changing', () => {
  it('asks again when more people match than the admin saw while scheduling a draft', async () => {
    expect(
      await refusal(InAppManagerService.updateBroadcast(ID, { scheduledAt: TOMORROW, expectedCount: 20 }))
    ).toMatchObject({ status: 409, code: 'AUDIENCE_CHANGED', extra: { currentCount: 25 } })
    expect(row()).toMatchObject({ status: 'draft', scheduled_at: null })

    await InAppManagerService.updateBroadcast(ID, { scheduledAt: TOMORROW, expectedCount: 25 })
    expect(row()).toMatchObject({ status: 'scheduled', scheduled_at: TOMORROW })
  })

  it('does not schedule a draft that somebody else changed after the admin saw it', async () => {
    const seen = row().updated_at as string
    await InAppManagerService.updateBroadcast(ID, { body: 'Bye' })
    row().updated_at = new Date(Date.parse(seen) + 1000).toISOString()

    expect(
      await refusal(InAppManagerService.updateBroadcast(ID, { scheduledAt: TOMORROW, expectedCount: 25, expectedUpdatedAt: seen }))
    ).toMatchObject({ status: 409, code: 'CONTENT_CHANGED', extra: { updatedAt: row().updated_at } })
    expect(row()).toMatchObject({ status: 'draft', scheduled_at: null, body: 'Bye' })

    await InAppManagerService.updateBroadcast(ID, { scheduledAt: TOMORROW, expectedUpdatedAt: row().updated_at as string })
    expect(row()).toMatchObject({ status: 'scheduled', body: 'Bye' })
  })

  it('accepts the version in the request, so the check cannot be skipped by accident', () => {
    const body = { scheduledAt: TOMORROW, expectedUpdatedAt: '2026-12-01T00:00:00.000Z' }
    expect(updateInAppSchema.parse(body)).toEqual(body)
  })

  it('still schedules from the edit form, which has no count', async () => {
    await InAppManagerService.updateBroadcast(ID, { scheduledAt: TOMORROW })
    expect(row().status).toBe('scheduled')
  })

  it('never returns an edited notification for a new one with its old text', async () => {
    const hello = { title: 'News', body: 'Hello', audience: 'all' as const }
    const first = await InAppManagerService.createBroadcast(hello)
    await InAppManagerService.updateBroadcast(first.id, { body: 'Bye' })
    const second = await InAppManagerService.createBroadcast(hello)
    expect(second.id).not.toBe(first.id)
    expect(second.body).toBe('Hello')
    expect((await InAppManagerService.getBroadcast(first.id))?.body).toBe('Bye')
  })

  it('still returns the first one after a save that changed nothing', async () => {
    const hello = { title: 'News', body: 'Hello', audience: 'all' as const }
    const first = await InAppManagerService.createBroadcast(hello)
    await InAppManagerService.updateBroadcast(first.id, { body: 'Hello', audience: 'all', recipientFilters: {} })
    expect((await InAppManagerService.createBroadcast(hello)).id).toBe(first.id)
  })

  it('goes back to draft when the scheduled time is removed', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'scheduled', scheduled_at: TOMORROW })]
    expect(await InAppManagerService.updateBroadcast(ID, { scheduledAt: null })).toMatchObject({ status: 'draft', scheduledAt: null })
  })

  it('says so when the copies learners already have could not be updated', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'completed', total_delivered: 1 })]
    db.fail('in_app_notifications', 'update')
    expect(await refusal(InAppManagerService.updateBroadcast(ID, { title: 'Fixed' }))).toMatchObject({ status: 503, code: 'INBOX_NOT_UPDATED' })
  })

  it('does not resume something whose time has passed, because it would go out at once', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'paused', scheduled_at: '2026-01-01T00:00:00.000Z' })]
    expect(await refusal(InAppManagerService.resumeBroadcast(ID))).toMatchObject({ status: 409, code: 'SCHEDULE_PASSED' })
    expect(row().status).toBe('paused')
  })

  it('cancels a send that is running and refuses one that is finished', async () => {
    db.tables.in_app_broadcasts = [broadcast({ status: 'sending' })]
    await InAppManagerService.cancelBroadcast(ID)
    expect(row().status).toBe('cancelled')
    db.tables.in_app_broadcasts = [broadcast({ status: 'completed' })]
    expect(await refusal(InAppManagerService.cancelBroadcast(ID))).toMatchObject({ status: 409 })
  })
})

describe('the list', () => {
  it.each([
    ['far past the end', 27, 9, 2, 2],
    ['right after the end', 25, 2, 1, 25],
    ['of a filter with nothing left', 0, 3, 1, 0],
    ['that is not a page number', 27, -1, 1, 25],
  ])('shows the last page for a page %s', async (_, rows, asked, page, shown) => {
    db.tables.in_app_broadcasts = [
      broadcast({ id: uuid(900), status: 'completed' }),
      ...Array.from({ length: rows }, (_, i) => broadcast({ id: uuid(i + 1) })),
    ]
    const list = await InAppManagerService.listBroadcasts(asked, 25, 'draft')
    expect(list).toMatchObject({ page, total: rows, totalPages: Math.max(1, Math.ceil(rows / 25)) })
    expect(list.broadcasts).toHaveLength(shown)
    expect(list.metrics.totalCreated).toBe(rows + 1)
  })

  beforeEach(() => {
    db.tables.in_app_broadcasts = [
      broadcast({ status: 'completed', total_delivered: 10, total_read: 0 }),
      broadcast({ id: uuid(2), idempotency_key: 'second', status: 'completed', total_delivered: 10, total_read: 4 }),
    ]
    db.tables.in_app_notifications = [inboxRow(ID, 1, true), inboxRow(ID, 2, true), inboxRow(ID, 3, false)]
  })

  it('shows the same reads in the totals as in the rows', async () => {
    const { broadcasts, metrics } = await InAppManagerService.listBroadcasts()
    expect(broadcasts.map((item) => [item.id, item.totalRead, item.readRate])).toEqual(
      expect.arrayContaining([
        [ID, 2, 20],
        // Its inbox rows have expired, so the stored number is the only one left.
        [uuid(2), 4, 40],
      ])
    )
    expect(metrics).toMatchObject({ totalDelivered: 20, totalRead: 6, averageReadRate: 30 })
    expect(row().total_read).toBe(2)
  })

  it('fails instead of showing an empty list or zeros', async () => {
    db.fail('in_app_broadcasts')
    await expect(InAppManagerService.listBroadcasts()).rejects.toThrow()
    db.failures.clear()
    db.fail('in_app_notifications')
    await expect(InAppManagerService.listBroadcasts()).rejects.toThrow()
  })
})
