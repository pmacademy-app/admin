/** Email broadcasts: who gets one, how often, and what the admin is told. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'

const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))

const { BroadcastService } = await import('@/lib/admin/broadcast-service')

const ID = uuid(1)
let db: CommsDb
let queueRuns: string[]

const person = (n: number): Row => ({
  id: uuid(100 + n),
  email: `person${n}@example.com`,
  name: `Person ${n}`,
  created_at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
})

const broadcast = (changes: Row = {}): Row => ({
  id: ID,
  name: 'December update',
  description: null,
  template_key: 'auth.welcome',
  subject_override: null,
  batch_size: 100,
  status: 'draft',
  recipient_filters: {},
  scheduled_at: null,
  started_at: null,
  completed_at: null,
  sent_count: 0,
  failed_count: 0,
  skipped_count: 0,
  total_recipients: null,
  last_batch_index: 0,
  created_by: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
  ...changes,
})

const row = () => db.tables.email_broadcasts[0]
const queue = () => db.tables.email_queue
const queueRow = (n: number, status: string): Row => ({
  id: uuid(5000 + n),
  broadcast_id: ID,
  user_id: uuid(100 + n),
  status,
  to_email: `person${n}@example.com`,
  template_key: 'auth.welcome',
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
  vi.stubEnv('LEARNER_SITE_URL', 'https://learner.test')
  vi.stubEnv('CRON_SECRET', 'test-secret')
  queueRuns = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    queueRuns.push(String(url))
    return Response.json({ success: true, result: { delivered: 1, failed: 0 } })
  })
  db = new CommsDb({
    users: Array.from({ length: 5 }, (_, i) => person(i + 1)),
    email_broadcasts: [broadcast()],
    email_queue: [],
    system_settings: [],
  })
  state.db = db
})

describe('sending now', () => {
  it('queues one email per person, fixes the audience and starts the learner queue once', async () => {
    const result = await BroadcastService.executeBroadcast(ID, { expectedCount: 5 })
    expect(result).toMatchObject({ status: 'completed', isComplete: true, queued: 5, skipped: 0, notQueued: 0, remaining: 0 })
    expect(queue().map((item) => item.user_id).sort()).toEqual([1, 2, 3, 4, 5].map((n) => uuid(100 + n)))
    expect(row()).toMatchObject({ status: 'completed', sent_count: 5, total_recipients: 5 })
    expect(row().recipient_filters).toMatchObject({ sourceFilters: {} })
    expect((row().recipient_filters as { userIds: string[] }).userIds).toHaveLength(5)
    expect(queueRuns).toEqual(['https://learner.test/api/cron/process-email-queue'])
  })

  it('reaches an audience of more than 1,000 people without repeating anyone', async () => {
    db.tables.users = Array.from({ length: 1203 }, (_, i) => person(i + 1))
    const result = await BroadcastService.executeBroadcast(ID, { expectedCount: 1203 })
    expect(result).toMatchObject({ queued: 1203, isComplete: true })
    expect(new Set(queue().map((item) => item.user_id)).size).toBe(1203)
  })

  it('stops and gives the new number when more people match than the admin saw', async () => {
    const err = await refusal(BroadcastService.executeBroadcast(ID, { expectedCount: 4 }))
    expect(err).toMatchObject({ status: 409, code: 'AUDIENCE_CHANGED', extra: { currentCount: 5 } })
    expect(await refusal(BroadcastService.executeBroadcast(ID, {}))).toMatchObject({ code: 'AUDIENCE_CHANGED' })
    expect(queue()).toHaveLength(0)
    expect(row().status).toBe('draft')
  })

  it('leaves out people who turned product updates off, and mails nobody when that cannot be read', async () => {
    db.tables.user_notification_preferences = [
      { user_id: uuid(101), all_notifications: true, all_email: true, learning_email: true, product_updates_email: false },
    ]
    expect(await BroadcastService.previewRecipientCount({})).toBe(4)
    expect(await BroadcastService.executeBroadcast(ID, { expectedCount: 4 })).toMatchObject({ queued: 4 })
    expect(queue().map((item) => item.user_id)).not.toContain(uuid(101))

    db.tables.email_broadcasts = [broadcast()]
    db.fail('user_notification_preferences')
    await expect(BroadcastService.executeBroadcast(ID, { expectedCount: 4 })).rejects.toThrow(
      'user_notification_preferences is unavailable'
    )
  })

  it('counts a person who unsubscribed after scheduling as skipped, once', async () => {
    db.tables.email_broadcasts = [
      broadcast({ status: 'scheduled', recipient_filters: { userIds: [uuid(101), uuid(102)], sourceFilters: {} } }),
    ]
    db.tables.email_suppressions = [{ id: uuid(9), email: 'person1@example.com' }]
    const result = await BroadcastService.executeBroadcast(ID, {})
    expect(result).toMatchObject({ queued: 1, skipped: 1, notQueued: 0, isComplete: true })
    expect(queue().find((item) => item.user_id === uuid(101))).toMatchObject({ status: 'skipped', skipped_reason: 'suppressed' })
    expect(row()).toMatchObject({ sent_count: 1, skipped_count: 1, failed_count: 0 })
  })

  it('does not finish while someone could not be checked, and finishes on the next run', async () => {
    db.tables.email_broadcasts = [broadcast({ recipient_filters: { userIds: [uuid(101)], sourceFilters: {} } })]
    db.fail('email_suppressions')
    expect(await BroadcastService.executeBroadcast(ID, {})).toMatchObject({
      queued: 0,
      notQueued: 1,
      isComplete: false,
      status: 'sending',
    })
    db.failures.clear()
    expect(await BroadcastService.executeBroadcast(ID, {})).toMatchObject({ queued: 1, isComplete: true, status: 'completed' })
  })

  it('does not get stuck on an account deleted since the audience was fixed', async () => {
    db.tables.email_broadcasts = [broadcast({ recipient_filters: { userIds: [uuid(777), uuid(101)], sourceFilters: {} } })]
    expect(await BroadcastService.executeBroadcast(ID, {})).toMatchObject({ queued: 1, isComplete: true })
  })

  it('refuses a second run that starts at the same moment', async () => {
    const results = await Promise.allSettled([
      BroadcastService.executeBroadcast(ID, { expectedCount: 5 }),
      BroadcastService.executeBroadcast(ID, { expectedCount: 5 }),
    ])
    expect(results.map((item) => item.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(queue()).toHaveLength(5)
  })

  it('says the emails are queued, not sent, when the learner site cannot be reached', async () => {
    vi.stubEnv('CRON_SECRET', '')
    const result = await BroadcastService.executeBroadcast(ID, { expectedCount: 5 })
    expect(result.queued).toBe(5)
    expect(result.notice).toContain('next run')
  })
})

describe('refusals before anything is queued', () => {
  it.each([
    ['a template the learner site does not know', { template_key: 'marketing.custom_news' }, 'TEMPLATE_NOT_SENDABLE'],
    ['a custom subject, which no email would show', { subject_override: 'Hello' }, 'SUBJECT_OVERRIDE_UNSUPPORTED'],
    ['a template that needs personal numbers', { template_key: 'learning.weekly_recap' }, 'MISSING_VARIABLES'],
    ['an email that is switched off', { template_key: 'inactive.resume_learning' }, 'EMAIL_SWITCHED_OFF'],
  ])('%s', async (_name, changes, code) => {
    db.tables.email_broadcasts = [broadcast(changes)]
    expect(await refusal(BroadcastService.executeBroadcast(ID, { expectedCount: 5 }))).toMatchObject({ status: 409, code })
    expect(await refusal(BroadcastService.scheduleBroadcast(ID, '2099-01-01T00:00:00.000Z', { expectedCount: 5 }))).toMatchObject({ status: 409, code })
    expect(queue()).toHaveLength(0)
  })

  it('while all email is paused', async () => {
    db.tables.system_settings = [{ key: 'email_global_pause', value: { enabled: true } }]
    expect(await refusal(BroadcastService.executeBroadcast(ID, { expectedCount: 5 }))).toMatchObject({ code: 'EMAIL_PAUSED' })
  })

  it('a send that started more than 48 hours ago, until it is confirmed', async () => {
    db.tables.email_broadcasts = [broadcast({ status: 'sending', started_at: '2026-01-01T00:00:00.000Z' })]
    expect(await refusal(BroadcastService.executeBroadcast(ID, { expectedCount: 5 }))).toMatchObject({
      status: 409,
      code: 'STALE_BROADCAST',
    })
    expect(await BroadcastService.executeBroadcast(ID, { expectedCount: 5, confirmStale: true })).toMatchObject({ queued: 5 })
  })

  it('a broadcast that is cancelled or finished', async () => {
    db.tables.email_broadcasts = [broadcast({ status: 'cancelled' })]
    expect(await refusal(BroadcastService.executeBroadcast(ID, { expectedCount: 5 }))).toMatchObject({
      status: 409,
      code: 'INVALID_STATUS',
    })
  })
})

describe('scheduling', () => {
  it('stores the exact people and the filters they came from', async () => {
    const at = '2099-01-01T09:00:00.000Z'
    expect(await BroadcastService.scheduleBroadcast(ID, at, { expectedCount: 5 })).toEqual({ recipientCount: 5 })
    expect(row()).toMatchObject({ status: 'scheduled', scheduled_at: at, total_recipients: 5 })
    expect(row().recipient_filters).toMatchObject({ userIds: expect.any(Array), sourceFilters: {} })
    expect((await BroadcastService.getBroadcast(ID))?.recipient_filters).toEqual({})
  })

  it('refuses a date that is not a date or is in the past', async () => {
    expect(await refusal(BroadcastService.scheduleBroadcast(ID, 'tomorrow'))).toMatchObject({ status: 400 })
    expect(await refusal(BroadcastService.scheduleBroadcast(ID, '2020-01-01T00:00:00.000Z'))).toMatchObject({ status: 400 })
  })
})

describe('cancelling', () => {
  it('stops the emails that are still waiting and leaves the rest alone', async () => {
    db.tables.email_broadcasts = [broadcast({ status: 'sending' })]
    db.tables.email_queue = [queueRow(1, 'pending'), queueRow(2, 'retrying'), queueRow(3, 'delivered'), queueRow(4, 'processing')]
    expect(await BroadcastService.cancelBroadcast(ID)).toEqual({ stoppedEmails: 2 })
    expect(row().status).toBe('cancelled')
    expect(queue().map((item) => item.status)).toEqual(['skipped', 'skipped', 'delivered', 'processing'])
    expect(queue()[0].skipped_reason).toBe('broadcast_cancelled')
  })

  it('says so when the waiting emails could not be stopped, and can be run again', async () => {
    db.tables.email_broadcasts = [broadcast({ status: 'sending' })]
    db.tables.email_queue = [queueRow(1, 'pending')]
    db.fail('email_queue', 'update')
    expect(await refusal(BroadcastService.cancelBroadcast(ID))).toMatchObject({ status: 503, code: 'CANCEL_INCOMPLETE' })
    db.failures.clear()
    expect(await BroadcastService.cancelBroadcast(ID)).toEqual({ stoppedEmails: 1 })
  })

  it('is not overwritten by a send that was running at the time', async () => {
    let cancelled = false
    db.beforeQuery = ({ table, op }) => {
      if (table === 'email_queue' && op === 'insert' && !cancelled) {
        cancelled = true
        row().status = 'cancelled'
      }
    }
    const result = await BroadcastService.executeBroadcast(ID, { expectedCount: 5 })
    expect(result.status).toBe('cancelled')
    expect(row().status).toBe('cancelled')
    expect(queue().every((item) => item.status === 'skipped')).toBe(true)
    expect(queueRuns).toHaveLength(0)
  })

  it('still stops waiting emails of a broadcast that finished queueing', async () => {
    db.tables.email_broadcasts = [broadcast({ status: 'completed' })]
    db.tables.email_queue = [queueRow(1, 'pending')]
    expect(await BroadcastService.cancelBroadcast(ID)).toEqual({ stoppedEmails: 1 })
    expect(row().status).toBe('cancelled')
    db.tables.email_broadcasts = [broadcast({ status: 'completed' })]
    expect(await refusal(BroadcastService.cancelBroadcast(ID))).toMatchObject({ status: 409 })
  })
})

describe('the audit log', () => {
  it('is written after the checks and before anything is sent or deleted', async () => {
    const recordAudit = vi.fn(async () => {
      throw new Error('audit log is down')
    })
    await refusal(BroadcastService.executeBroadcast(ID, { expectedCount: 1, recordAudit }))
    expect(recordAudit).not.toHaveBeenCalled()

    await expect(BroadcastService.executeBroadcast(ID, { expectedCount: 5, recordAudit })).rejects.toThrow('audit log is down')
    await expect(BroadcastService.deleteBroadcast(ID, recordAudit)).rejects.toThrow('audit log is down')
    expect(row().status).toBe('draft')
    expect(queue()).toHaveLength(0)
  })
})

describe('drafts', () => {
  it('cannot be edited or deleted once sending has started', async () => {
    db.tables.email_broadcasts = [broadcast({ status: 'sending' })]
    expect(await refusal(BroadcastService.updateBroadcast(ID, { name: 'New' }))).toMatchObject({ status: 409 })
    expect(await refusal(BroadcastService.deleteBroadcast(ID))).toMatchObject({ status: 409 })
    expect(row().name).toBe('December update')
  })
})
