/** Rules every communications route shares: limits on sending, none on stopping, checked input. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'
import { callRoute } from './helpers/route-call'

const state = vi.hoisted(() => ({
  db: null as unknown,
  auditWorks: true,
  limitReached: false,
  limits: [] as Array<{ key: string; failClosed?: boolean }>,
}))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/rate-limit', () => ({
  evaluatePersistentRateLimit: async (key: string, options: { failClosed?: boolean }) => {
    state.limits.push({ key, failClosed: options.failClosed })
    return { success: !state.limitReached, resetInMs: 30_000 }
  },
}))
vi.mock('next/cache', async (original) => ({
  ...(await original<typeof import('next/cache')>()),
  revalidatePath: () => {},
  revalidateTag: () => {},
}))
vi.mock('@/lib/admin/guard', () => {
  const log = async () => state.auditWorks
  return {
    requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com' }),
    logAdminAction: log,
    logAdminActionStrict: log,
  }
})

const API = '../../app/api/admin'
const [productionSend, testSend, templateTestSend, queue, retryAll, retrySelected, retryOne, runNow, automations, schedule, preview] =
  await Promise.all([
    import(`${API}/emails/production-send/route`),
    import(`${API}/emails/test-send/route`),
    import(`${API}/notifications/templates/[key]/test-send/route`),
    import(`${API}/emails/queue/route`),
    import(`${API}/emails/queue/retry-all/route`),
    import(`${API}/emails/queue/retry-selected/route`),
    import(`${API}/emails/queue/[id]/retry/route`),
    import(`${API}/emails/automations/run-now/route`),
    import(`${API}/emails/automations/route`),
    import(`${API}/emails/automations/schedule/route`),
    import(`${API}/emails/preview/route`),
  ])
const [emailItem, emailExecute, emailSchedule, emailCancel, inAppCreate, inAppItem, inAppExecute, inAppPause, inAppCancel, inAppResume] =
  await Promise.all([
    import(`${API}/emails/broadcasts/[id]/route`),
    import(`${API}/emails/broadcasts/[id]/execute/route`),
    import(`${API}/emails/broadcasts/[id]/schedule/route`),
    import(`${API}/emails/broadcasts/[id]/cancel/route`),
    import(`${API}/notifications/in-app/route`),
    import(`${API}/notifications/in-app/[id]/route`),
    import(`${API}/notifications/in-app/[id]/execute/route`),
    import(`${API}/notifications/in-app/[id]/pause/route`),
    import(`${API}/notifications/in-app/[id]/cancel/route`),
    import(`${API}/notifications/in-app/[id]/resume/route`),
  ])

const ID = uuid(1)
const params = { id: ID, key: 'auth.welcome' }
const later = new Date(Date.now() + 86_400_000).toISOString()
let db: CommsDb
let learnerCalls: string[]

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubEnv('LEARNER_SITE_URL', 'https://learner.test')
  vi.stubEnv('CRON_SECRET', 'test-secret')
  vi.stubEnv('RESEND_API_KEY', '')
  learnerCalls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    learnerCalls.push(String(url))
    return Response.json({ success: true, recapsQueued: 12, remindersQueued: 0 })
  })
  db = new CommsDb({
    system_settings: [],
    users: [{ id: ID, email: 'asha@example.com', name: 'Asha' }],
    email_queue: [{ id: ID, status: 'failed', to_email: 'asha@example.com', template_key: 'auth.welcome', template_variables: { a: 1 }, failed_at: new Date().toISOString() }],
    email_broadcasts: [{ id: ID, status: 'draft', template_key: 'auth.welcome', recipient_filters: {} }],
    in_app_broadcasts: [{ id: ID, status: 'scheduled', title: 'Hi', body: 'Hello', audience: 'all', scheduled_at: later }],
  })
  Object.assign(state, { db, auditWorks: true, limitReached: false, limits: [] })
})

describe('everything that can send is limited, and refuses when the limiter is down', () => {
  it.each<[string, { POST: Parameters<typeof callRoute>[0] }, Row]>([
    ['production send', productionSend, { targetUserId: ID, templateKey: 'auth.welcome' }],
    ['test send', testSend, { templateKey: 'auth.welcome', toEmail: 'a@example.com' }],
    ['template test send', templateTestSend, { recipientEmail: 'a@example.com' }],
    ['queue run', queue, {}],
    ['retry all', retryAll, {}],
    ['retry selected', retrySelected, { ids: [ID] }],
    ['retry one', retryOne, {}],
    ['run now', runNow, { type: 'weekly_recap' }],
    ['email broadcast execute', emailExecute, { expectedCount: 1 }],
    ['email broadcast schedule', emailSchedule, { scheduledAt: later, expectedCount: 1 }],
    ['in-app create', inAppCreate, { title: 'Hi', body: 'Hello' }],
    ['in-app execute', inAppExecute, { expectedCount: 1 }],
  ])('%s', async (_name, route, body) => {
    state.limitReached = true
    expect(await callRoute(route.POST, { params, body })).toMatchObject({ status: 429, body: { code: 'RATE_LIMITED' } })
    expect(state.limits).toEqual([{ key: expect.stringContaining('admin-1'), failClosed: true }])
    expect(learnerCalls).toEqual([])
    expect(db.log.filter(({ op }) => op !== 'select')).toEqual([])
  })
})

describe('stopping always works', () => {
  it.each<[string, { POST: Parameters<typeof callRoute>[0] }, Row | undefined]>([
    ['cancel an email broadcast', emailCancel, undefined],
    ['pause an in-app notification', inAppPause, undefined],
    ['cancel an in-app notification', inAppCancel, undefined],
    ['pause all email', automations, { settingKey: 'global_pause', payload: { enabled: true } }],
    ['switch off one email', automations, { settingKey: 'toggle', payload: { automationKey: 'auth.welcome', enabled: false } }],
  ])('%s, over the limit and without an audit log', async (_name, route, body) => {
    state.limitReached = true
    state.auditWorks = false
    expect(await callRoute(route.POST, { params, body })).toMatchObject({ status: 200, body: { success: true } })
  })
})

describe('cancelling an email broadcast', () => {
  const cancel = async (...statuses: string[]) => {
    db.tables.email_broadcasts[0].status = 'sending'
    db.tables.email_queue = statuses.map((status, n) => ({ id: uuid(100 + n), broadcast_id: ID, user_id: uuid(200 + n), status }))
    return (await callRoute(emailCancel.POST, { params })).body
  }

  it('never says nothing was waiting while emails were being sent', async () => {
    expect(await cancel('processing', 'processing')).toEqual({
      success: true,
      stoppedEmails: 0,
      inFlightEmails: 2,
      message: 'Broadcast cancelled. 2 emails were already being sent, so a few of them may still arrive.',
    })
    expect((await cancel('processing', 'pending')).message).toBe(
      'Broadcast cancelled. 1 waiting email will not go out. 1 email was already being sent and may still arrive.'
    )
    expect((await cancel('delivered')).message).toBe('Broadcast cancelled. No emails were waiting.')
  })
})

describe('sending an in-app notification with a double click', () => {
  it('reports the first one when it finishes while the second is being checked', async () => {
    // The writer does nothing without these two. No request is made: the client is the fake.
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
    const create = () => callRoute(inAppCreate.POST, { body: { title: 'Hi', body: 'Hello', status: 'sending', expectedCount: 1 } })
    const first = await create()
    const saved = db.tables.in_app_broadcasts[1]
    expect(first).toMatchObject({ status: 201, body: { item: { status: 'completed' } } })

    saved.status = 'sending'
    let reads = 0
    db.beforeQuery = ({ table, op }) => {
      if (table === 'in_app_broadcasts' && op === 'select' && ++reads === 2) saved.status = 'completed'
    }
    expect(await create()).toMatchObject({ status: 201, body: { success: true, item: { id: saved.id, status: 'completed' } } })
    expect(db.tables.in_app_notifications).toHaveLength(1)
  })
})

describe('confirming what was on screen', () => {
  it.each<[string, { POST: Parameters<typeof callRoute>[0] }, Row]>([
    ['email execute', emailExecute, { expectedCount: 1 }],
    ['email schedule', emailSchedule, { scheduledAt: later, expectedCount: 1 }],
    ['in-app execute', inAppExecute, { expectedCount: 1 }],
  ])('%s answers 409 when it changed since, and 400 for a time that is not one', async (_name, route, body) => {
    db.tables.email_broadcasts[0].updated_at = '2026-12-02T00:00:00.000Z'
    db.tables.in_app_broadcasts[0].updated_at = '2026-12-02T00:00:00.000Z'
    const run = (expectedUpdatedAt: string) => callRoute(route.POST, { params, body: { ...body, expectedUpdatedAt } })
    expect(await run('2026-12-01T00:00:00.000Z')).toMatchObject({
      status: 409,
      body: { code: 'CONTENT_CHANGED', updatedAt: '2026-12-02T00:00:00.000Z' },
    })
    expect((await run('yesterday')).status).toBe(400)
    expect(learnerCalls).toEqual([])
  })
})

describe('checked input', () => {
  it.each<[string, Parameters<typeof callRoute>[0], string, Row?]>([
    ['email broadcast', emailItem.GET, 'GET'],
    ['email broadcast delete', emailItem.DELETE, 'DELETE'],
    ['email broadcast execute', emailExecute.POST, 'POST', { expectedCount: 1 }],
    ['email broadcast cancel', emailCancel.POST, 'POST'],
    ['in-app', inAppItem.GET, 'GET'],
    ['in-app execute', inAppExecute.POST, 'POST', { expectedCount: 1 }],
    ['in-app resume', inAppResume.POST, 'POST'],
    ['retry one', retryOne.POST, 'POST'],
  ])('%s answers 400 for an id that is not one', async (_name, handler, method, body) => {
    expect(await callRoute(handler, { method, params: { id: 'abc' }, body })).toMatchObject({ status: 400, body: { code: 'VALIDATION' } })
  })

  it.each<[string, Parameters<typeof callRoute>[0], Row]>([
    ['automations', automations.POST, { settingKey: 'everything', payload: {} }],
    ['automations', automations.POST, { settingKey: 'toggle', payload: { automationKey: 'made.up', enabled: true } }],
    ['automations', automations.POST, { settingKey: 'daily_limit', payload: { limit: 5 } }],
    ['schedule', schedule.POST, { weeklyRecap: { dayOfWeek: 7 } }],
    ['schedule', schedule.POST, { dailyReminder: { hourUtc: 3.5 } }],
    ['schedule', schedule.POST, {}],
    ['run now', runNow.POST, { type: 'lifecycle' }],
  ])('%s answers 400 for %j', async (_name, handler, body) => {
    expect((await callRoute(handler, { body })).status).toBe(400)
    expect(db.tables.system_settings).toEqual([])
    expect(learnerCalls).toEqual([])
  })
})

describe('run now', () => {
  const run = (type = 'weekly_recap') => callRoute(runNow.POST, { body: { type } })

  it('runs the real job once and queues nothing itself', async () => {
    const { status, body } = await run()
    expect(status).toBe(200)
    expect(body).toMatchObject({ success: true, state: 'finished', queuedCount: 12 })
    expect(body.message).toContain('local send window')
    expect(learnerCalls).toEqual(['https://learner.test/api/cron/weekly-recap'])
    expect(db.log.some(({ table }) => table === 'email_queue')).toBe(false)
  })

  it('reports a job that did not run', async () => {
    vi.mocked(globalThis.fetch).mockImplementation(async () => Response.json({}, { status: 500 }))
    expect((await run()).status).toBe(502)
    vi.stubEnv('CRON_SECRET', '')
    expect((await run()).status).toBe(503)
  })

  it('says "still running" after a timeout, without a number', async () => {
    vi.mocked(globalThis.fetch).mockRejectedValue(Object.assign(new Error('timeout'), { name: 'TimeoutError' }))
    expect((await run()).body).toMatchObject({ state: 'running', queuedCount: null })
  })

  it.each([
    ['email_global_pause', { enabled: true }, 'EMAIL_PAUSED'],
    ['email_automations', { 'learning.weekly_recap': false }, 'EMAIL_SWITCHED_OFF'],
    ['email_digest_schedules', { weeklyRecap: { enabled: false } }, 'SCHEDULE_OFF'],
  ])('refuses while %s says no', async (key, value, code) => {
    db.tables.system_settings.push({ key, value })
    expect(await run()).toMatchObject({ status: 409, body: { code } })
    expect(learnerCalls).toEqual([])
  })
})

describe('settings that cannot be read', () => {
  it('changes nothing and says so', async () => {
    db.tables.system_settings.push({ key: 'email_automations', value: { 'learning.weekly_recap': false } })
    db.fail('system_settings', 'select')
    const toggle = await callRoute(automations.POST, {
      body: { settingKey: 'toggle', payload: { automationKey: 'auth.welcome', enabled: true } },
    })
    expect(toggle).toMatchObject({ status: 503, body: { code: 'NOT_SAVED', error: expect.stringContaining('nothing was changed') } })
    expect((await callRoute(schedule.POST, { body: { weeklyRecap: { enabled: true } } })).status).toBe(503)
    expect(db.tables.system_settings).toHaveLength(1)
  })
})

describe('preview', () => {
  it('shows the subject the email really goes out with', async () => {
    const run = (body: Row) => callRoute(preview.POST, { body: { template_key: 'auth.welcome', ...body } })
    const plain = await run({})
    const custom = await run({ subject_override: 'Win a prize' })
    expect((custom.body.data as Row).subject).toBe((plain.body.data as Row).subject)
    expect(custom.body.notice).toContain('custom subject is not supported')
    expect((await run({ template_key: 'made.up' })).status).toBe(404)
  })
})
