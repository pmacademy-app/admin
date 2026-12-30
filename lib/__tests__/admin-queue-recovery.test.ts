/** Sending failed emails again, and the numbers of the queue page. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'
import { callRoute } from './helpers/route-call'

const state = vi.hoisted(() => ({ db: null as unknown, admin: '', auditWorks: true, audits: [] as unknown[][], shellRefreshes: 0 }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/admin/bounded-cache', () => ({ cacheWithMaxAge: (read: unknown) => read }))
vi.mock('@/lib/admin/cache-tags', async (original) => ({
  ...(await original<typeof import('@/lib/admin/cache-tags')>()),
  revalidateAdminShell: () => {
    state.shellRefreshes++
  },
  revalidateAdminTag: () => {},
}))
vi.mock('@/lib/admin/guard', () => {
  const log = async (...args: unknown[]) => {
    state.audits.push(args)
    return state.auditWorks
  }
  return {
    requireAdminUser: async () => ({ authorized: true, userId: state.admin, email: 'admin@example.com' }),
    logAdminAction: log,
    logAdminActionStrict: log,
  }
})

const { POST: retryAll } = await import('@/app/api/admin/emails/queue/retry-all/route')
const { POST: retrySelected } = await import('@/app/api/admin/emails/queue/retry-selected/route')
const { POST: retryOne } = await import('@/app/api/admin/emails/queue/[id]/retry/route')
const { POST: block } = await import('@/app/api/admin/emails/queue/block/route')
const { POST: unblock } = await import('@/app/api/admin/emails/queue/[id]/unblock/route')
const { POST: runQueue } = await import('@/app/api/admin/emails/queue/route')
const { GET: metrics } = await import('@/app/api/admin/emails/queue/metrics/route')

const HOUR = 3_600_000
const DAY = 24 * HOUR
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
let db: CommsDb
let adminNumber = 0

const email = (n: number, changes: Row = {}): Row => ({
  id: uuid(n),
  to_email: `person${n}@example.com`,
  template_key: 'learning.weekly_recap',
  template_variables: { userName: 'Asha' },
  status: 'failed',
  attempt_count: 3,
  failed_at: ago(HOUR),
  processing_at: null,
  next_retry_at: null,
  broadcast_id: null,
  created_at: ago(2 * HOUR),
  ...changes,
})
const statusOf = (n: number) => db.tables.email_queue.find((row) => row.id === uuid(n))?.status
const useRows = (...rows: Row[]) => {
  db.tables.email_queue = rows
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  db = new CommsDb({ email_queue: [], email_suppressions: [], email_broadcasts: [] })
  Object.assign(state, { db, admin: `admin-${++adminNumber}`, auditWorks: true, audits: [], shellRefreshes: 0 })
})

describe('retry all', () => {
  const run = (body: Row = {}) => callRoute(retryAll, { body })

  it('takes failed and dead letter emails, and leaves everything else alone', async () => {
    useRows(
      email(1),
      email(2, { status: 'dead_letter' }),
      email(3, { status: 'delivered' }),
      email(4, { status: 'retrying' }),
      email(5, { status: 'skipped' })
    )
    const { status, body } = await run()
    expect(status).toBe(200)
    expect(body).toMatchObject({ success: true, matched: 2, retried: 2, olderSkipped: 0, remaining: 0 })
    expect([1, 2, 3, 4, 5].map(statusOf)).toEqual(['pending', 'pending', 'delivered', 'retrying', 'skipped'])
    expect(db.tables.email_queue[0]).toMatchObject({ attempt_count: 0, failed_at: null, next_retry_at: null })
  })

  it('leaves emails that failed more than a week ago, and says how many', async () => {
    useRows(email(1), email(2, { failed_at: ago(8 * DAY) }), email(3, { status: 'dead_letter', failed_at: null }))
    const { body } = await run()
    expect(body).toMatchObject({ retried: 1, olderSkipped: 2 })
    expect(body.message).toContain('2 emails failed more than 7 days ago')
    expect([2, 3].map(statusOf)).toEqual(['failed', 'dead_letter'])
  })

  it('answers 409 with the reason when there is nothing to retry', async () => {
    useRows(email(1, { failed_at: ago(30 * DAY) }))
    expect(await run()).toMatchObject({ status: 409, body: { code: 'NOTHING_RETRIED', olderSkipped: 1, retried: 0 } })
    expect(statusOf(1)).toBe('failed')
  })

  it('does not send an email again that was picked up in the meantime', async () => {
    useRows(email(1), email(2))
    db.beforeQuery = ({ op }) => {
      if (op === 'update') db.tables.email_queue[0].status = 'delivered'
    }
    expect((await run()).body).toMatchObject({ retried: 1, changed: 1 })
    expect(statusOf(1)).toBe('delivered')
  })

  it('leaves out suppressed people, cancelled broadcasts and expired sign-in emails', async () => {
    db.tables.email_suppressions.push({ email: 'person1@example.com' })
    db.tables.email_broadcasts.push({ id: uuid(50), status: 'cancelled' })
    useRows(
      email(1, { to_email: 'Person1@Example.com' }),
      email(2, { broadcast_id: uuid(50) }),
      email(3, { template_key: 'auth.password_reset', template_variables: { _scrubbed: 'dead_letter' } }),
      email(4)
    )
    expect((await run()).body).toMatchObject({ retried: 1, suppressed: 1, cancelled: 1, expired: 1 })
    expect([1, 2, 3, 4].map(statusOf)).toEqual(['suppressed', 'failed', 'failed', 'pending'])
  })

  it.each(['email_suppressions', 'user_notification_preferences'])('changes nothing when %s cannot be read', async (table) => {
    useRows(email(1, { user_id: uuid(201) }))
    db.fail(table)
    expect((await run()).status).toBe(500)
    expect(statusOf(1)).toBe('failed')
  })

  it('leaves out people who turned these emails off since, and nobody else', async () => {
    db.tables.user_notification_preferences = [
      { user_id: uuid(201), all_notifications: true, all_email: true, learning_email: false },
      { user_id: uuid(202), all_notifications: true, all_email: true, achievements_email: false },
      { user_id: uuid(203), all_notifications: true, all_email: false },
    ]
    useRows(
      email(1, { status: 'dead_letter', user_id: uuid(201) }),
      email(2, { user_id: uuid(202) }),
      email(3, { user_id: uuid(202), template_key: 'achievement.badge_earned' }),
      email(4, { user_id: uuid(203), template_key: 'auth.welcome' }),
      email(5, { user_id: uuid(203), template_key: 'auth.verify_email' }),
      email(6, { user_id: uuid(203), priority: 1 }),
      // An email from an admin follows the learning switch, whatever its template is.
      email(7, { user_id: uuid(202), template_key: 'achievement.badge_earned', event_type: 'admin.manual_trigger' })
    )
    const { body } = await run()
    expect(body).toMatchObject({ retried: 4, optedOut: 3, suppressed: 0 })
    expect(body.message).toContain('3 people turned these emails off')
    expect([1, 2, 3, 4, 5, 6, 7].map(statusOf)).toEqual(['skipped', 'pending', 'skipped', 'skipped', 'pending', 'pending', 'pending'])
    expect(db.tables.email_queue[0].skipped_reason).toBe('opted_out')
  })

  it('checks a broadcast against the same switches as when it was sent', async () => {
    db.tables.user_notification_preferences = [
      { user_id: uuid(201), all_notifications: true, all_email: true, learning_email: true, product_updates_email: false },
    ]
    useRows(email(1, { user_id: uuid(201), event_type: 'admin.broadcast' }), email(2, { user_id: uuid(202), event_type: 'admin.broadcast' }))
    expect((await run()).body).toMatchObject({ retried: 1, optedOut: 1 })
    expect([1, 2].map(statusOf)).toEqual(['skipped', 'pending'])
  })

  it('leaves a broadcast cancelled that the learner site has written over', async () => {
    db.tables.email_broadcasts.push({
      id: uuid(50),
      status: 'completed',
      recipient_filters: { userIds: [], sourceFilters: {}, cancelledAt: ago(HOUR) },
    })
    useRows(email(1, { broadcast_id: uuid(50) }))
    expect(await run()).toMatchObject({ status: 409, body: { code: 'NOTHING_RETRIED', cancelled: 1 } })
  })

  it('works in runs of 200 and says how many are left', async () => {
    useRows(...Array.from({ length: 250 }, (_, i) => email(i + 1)))
    expect((await run()).body).toMatchObject({ retried: 200, remaining: 50 })
    expect((await run()).body).toMatchObject({ retried: 50, remaining: 0 })
  })

  it('refuses a filter that is not about failed emails, and stops when the audit fails', async () => {
    useRows(email(1))
    expect((await run({ statusFilter: 'delivered' })).status).toBe(400)
    state.auditWorks = false
    expect(await run()).toMatchObject({ status: 503, body: { code: 'AUDIT_FAILED' } })
    expect(statusOf(1)).toBe('failed')
  })
})

describe('retry selected', () => {
  const run = (ids: unknown) => callRoute(retrySelected, { body: { ids } })

  it('takes the failed ones and counts the rest', async () => {
    useRows(email(1), email(2, { status: 'dead_letter', failed_at: ago(30 * DAY) }), email(3, { status: 'delivered' }))
    const { body } = await run([uuid(1), uuid(2), uuid(3), uuid(3)])
    expect(body).toMatchObject({ success: true, requested: 3, retried: 2, notFailed: 1 })
    expect([1, 2, 3].map(statusOf)).toEqual(['pending', 'pending', 'delivered'])
  })

  it('does not report success when nothing was retried', async () => {
    useRows(email(3, { status: 'delivered' }))
    expect(await run([uuid(3)])).toMatchObject({ status: 409, body: { code: 'NOTHING_RETRIED', notFailed: 1 } })
  })

  it.each([[[]], [['nope']], ['x'], [Array.from({ length: 101 }, (_, i) => uuid(i))]])('answers 400 for bad ids', async (ids) => {
    expect((await run(ids)).status).toBe(400)
  })
})

describe('retry one', () => {
  const run = (id: string = uuid(1)) => callRoute(retryOne, { params: { id } })

  it('puts a failed email back and does it only once', async () => {
    useRows(email(1))
    const answers = await Promise.all([run(), run()])
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
    expect(statusOf(1)).toBe('pending')
  })

  it.each([
    ['delivered', {}, 'INVALID_STATUS'],
    ['processing', { processing_at: ago(60_000) }, 'INVALID_STATUS'],
    ['skipped', { broadcast_id: uuid(50) }, 'BROADCAST_CANCELLED'],
  ])('refuses one that is %s', async (status, changes, code) => {
    db.tables.email_broadcasts.push({ id: uuid(50), status: 'cancelled' })
    useRows(email(1, { status, ...changes }))
    expect(await run()).toMatchObject({ status: 409, body: { code } })
    expect(statusOf(1)).toBe(status)
  })

  it('refuses a person who was left out of a broadcast because they opted out', async () => {
    useRows(email(1, { status: 'skipped', skipped_reason: 'opted_out', event_type: 'admin.broadcast' }))
    expect(await run()).toMatchObject({ status: 409, body: { code: 'RECIPIENT_OPTED_OUT' } })
    expect(statusOf(1)).toBe('skipped')
  })

  it('takes one that got stuck while sending', async () => {
    useRows(email(1, { status: 'processing', processing_at: ago(HOUR) }))
    expect((await run()).status).toBe(200)
    expect(statusOf(1)).toBe('pending')
  })

  it('marks a suppressed address and says so', async () => {
    useRows(email(1, { to_email: 'Person1@Example.com' }))
    db.tables.email_suppressions.push({ email: 'person1@example.com' })
    expect(await run()).toMatchObject({ status: 409, body: { code: 'RECIPIENT_SUPPRESSED' } })
    expect(statusOf(1)).toBe('suppressed')
    // The failed count in the menu went down, although the answer is a refusal.
    expect(state.shellRefreshes).toBe(1)
  })

  it('answers 400 for a bad id and 404 for an unknown one', async () => {
    expect((await run('nope')).status).toBe(400)
    expect((await run(uuid(77))).status).toBe(404)
  })
})

describe('never sending to an address again', () => {
  const run = (...numbers: number[]) => callRoute(block, { body: { ids: numbers.map((n) => uuid(n)) } })
  const undo = (n = 1) => callRoute(unblock, { params: { id: uuid(n) } })
  const blocks = () => db.tables.email_suppressions.map(({ email, reason }) => ({ email, reason }))

  it('blocks the address, and takes every failed email to it out of the failed list', async () => {
    useRows(
      email(1, { to_email: 'Asha@Example.com' }),
      email(2, { to_email: 'Asha@Example.com', status: 'retrying' }),
      email(3, { to_email: 'Asha@Example.com', status: 'delivered' }),
      email(4)
    )
    expect(await run(1)).toMatchObject({ status: 200, body: { blocked: 1 } })
    expect(blocks()).toEqual([{ email: 'asha@example.com', reason: 'admin_blocked' }])
    expect([1, 2, 3, 4].map(statusOf)).toEqual(['suppressed', 'suppressed', 'delivered', 'failed'])
    expect(state.audits).toHaveLength(1)
    expect(state.shellRefreshes).toBe(1)
    expect(await callRoute(retryOne, { params: { id: uuid(1) } })).toMatchObject({ body: { code: 'RECIPIENT_SUPPRESSED' } })
  })

  it('lets a sign-in email that waits for its next try go out', async () => {
    const to_email = 'person1@example.com'
    useRows(email(1), email(2, { to_email, status: 'retrying', template_key: 'auth.password_reset' }))
    expect((await run(1)).status).toBe(200)
    expect([1, 2].map(statusOf)).toEqual(['suppressed', 'retrying'])
  })

  it('takes several at once and keeps the reason of an address that was blocked before', async () => {
    db.tables.email_suppressions.push({ email: 'person1@example.com', reason: 'spam_complaint' })
    useRows(email(1), email(2))
    expect((await run(1, 2)).body).toMatchObject({ blocked: 2 })
    expect(blocks()).toEqual([
      { email: 'person1@example.com', reason: 'spam_complaint' },
      { email: 'person2@example.com', reason: 'admin_blocked' },
    ])
  })

  it('changes nothing when it cannot be recorded', async () => {
    state.auditWorks = false
    useRows(email(1))
    expect((await run(1)).status).toBe(503)
    expect(blocks()).toEqual([])
    expect(statusOf(1)).toBe('failed')
  })

  it.each(['admin_blocked', 'invalid_address'])('can take back %s', async (reason) => {
    useRows(email(1, { status: 'suppressed' }))
    db.tables.email_suppressions.push({ email: 'person1@example.com', reason })
    expect((await undo()).status).toBe(200)
    expect(blocks()).toEqual([])
  })

  it.each(['user_unsubscribe', 'spam_complaint', 'hard_bounce'])('never takes back %s', async (reason) => {
    useRows(email(1, { status: 'suppressed' }))
    db.tables.email_suppressions.push({ email: 'person1@example.com', reason })
    expect(await undo()).toMatchObject({ status: 409, body: { code: 'BLOCK_STAYS' } })
    expect(blocks()).toHaveLength(1)
  })
})

describe('running the queue now', () => {
  const run = () => callRoute(runQueue, { body: {} })
  const answer = (body: unknown, status = 200) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }))

  beforeEach(() => {
    vi.stubEnv('LEARNER_SITE_URL', 'https://learner.test')
    vi.stubEnv('CRON_SECRET', 'test-secret')
  })

  it('reports the numbers of the learner site', async () => {
    answer({ success: true, result: { delivered: 4, failed: 1 } })
    expect((await run()).body).toMatchObject({ success: true, state: 'finished', result: { delivered: 4, failed: 1 } })
  })

  it('does not make up numbers when the run did not start', async () => {
    answer({ error: 'no' }, 500)
    const { body } = await run()
    expect(body).toMatchObject({ state: 'not_started', result: null })
    expect(body.message).toContain('did not start')
  })
})

describe('queue numbers', () => {
  it('counts the last 24 hours by the time it happened, and keeps all-time apart', async () => {
    useRows(
      email(1, { status: 'delivered', delivered_at: ago(HOUR) }),
      email(2, { status: 'delivered', delivered_at: ago(3 * DAY) }),
      email(3, { failed_at: ago(HOUR) }),
      email(4, { status: 'dead_letter', failed_at: ago(2 * HOUR) }),
      email(5, { failed_at: ago(3 * DAY) }),
      email(6, { status: 'retrying', failed_at: null })
    )
    const { body } = await callRoute(metrics, { method: 'GET' })
    expect(body.metrics).toMatchObject({
      delivered24h: 1,
      failed24h: 2,
      retrying: 1,
      allTime: { total: 6, delivered: 2, failed: 2, deadLetter: 1 },
    })
  })

  it('fails instead of showing zero when the queue cannot be read', async () => {
    db.fail('email_queue')
    expect((await callRoute(metrics, { method: 'GET' })).status).toBe(500)
  })
})
