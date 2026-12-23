/** One real email to one learner, and test emails: what is sent, how often, and what the admin is told. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid } from './helpers/comms-db-fake'
import { callRoute } from './helpers/route-call'

const state = vi.hoisted(() => ({ db: null as unknown, admin: '', auditWorks: true, audits: [] as unknown[][] }))
const sendEmail = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/email', () => ({ sendEmail }))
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

const { POST: productionSend } = await import('@/app/api/admin/emails/production-send/route')
const { POST: testSend } = await import('@/app/api/admin/emails/test-send/route')
const { POST: templateTestSend } = await import('@/app/api/admin/notifications/templates/[key]/test-send/route')

const LEARNER = uuid(1)
let db: CommsDb
let adminNumber = 0
/** What the learner site does with the queue when it is asked to run. */
let learnerRun: () => Promise<Response>
let learnerCalls: number

const queue = () => db.tables.email_queue
const variables = () => queue()[0].template_variables as Record<string, unknown>
const send = (body: Record<string, unknown> = {}) =>
  callRoute(productionSend, { body: { targetUserId: LEARNER, templateKey: 'auth.welcome', ...body } })
const deliver = async () => {
  for (const item of queue()) if (item.status === 'pending') item.status = 'delivered'
  return Response.json({ success: true, result: { delivered: 1, failed: 0 } })
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.stubEnv('LEARNER_SITE_URL', 'https://learner.test')
  vi.stubEnv('CRON_SECRET', 'test-secret')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  learnerCalls = 0
  learnerRun = deliver
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    learnerCalls++
    return learnerRun()
  })
  sendEmail.mockReset().mockResolvedValue({ success: true, id: 'provider-1' })
  db = new CommsDb({
    users: [{ id: LEARNER, email: 'asha@example.com', name: 'Asha' }],
    email_queue: [],
    system_settings: [],
    email_suppressions: [],
  })
  Object.assign(state, { db, admin: `admin-${++adminNumber}`, auditWorks: true, audits: [] })
})

describe('sending one real email', () => {
  it('says "sent" only when the learner site delivered it', async () => {
    const { status, body } = await send()
    expect(status).toBe(200)
    expect(body).toMatchObject({ success: true, status: 'delivered', delivery: 'sent', alreadyQueued: false, queueId: queue()[0].id })
    expect(queue()).toHaveLength(1)
    expect(learnerCalls).toBe(1)
  })

  it('answers success with "queued" when the learner site cannot be reached', async () => {
    learnerRun = async () => {
      throw new Error('offline')
    }
    const { status, body } = await send()
    expect(status).toBe(200)
    expect(body).toMatchObject({ success: true, delivery: 'queued', status: 'pending' })
    expect(body.message).toContain('next run')
    expect(body.message).not.toMatch(/\bsent to\b/i)
  })

  it('answers success with "queued" when the site address is not set up', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await send()).body).toMatchObject({ success: true, delivery: 'queued' })
    expect(learnerCalls).toBe(0)
  })

  it('does not fail when the status cannot be read after the email was queued', async () => {
    learnerRun = async () => {
      db.fail('email_queue', 'select')
      return Response.json({ success: true, result: {} })
    }
    expect(await send()).toMatchObject({ status: 200, body: { success: true, delivery: 'queued' } })
  })

  it('finds the first email when the same request comes again, instead of queueing a second', async () => {
    const first = await send()
    const second = await send()
    expect(queue()).toHaveLength(1)
    expect(second.body).toMatchObject({ success: true, alreadyQueued: true, queueId: first.body.queueId })
    expect(second.body.message).toContain('not sent again')
  })

  it('treats two clicks at the same moment as one email', async () => {
    const answers = await Promise.all([send(), send()])
    expect(queue()).toHaveLength(1)
    expect(answers.map(({ body }) => body.alreadyQueued).sort()).toEqual([false, true])
  })

  it.each(['2026-12-10T10:00:00.000Z', '2026-12-10T10:09:59.500Z'])(
    'finds it whatever the clock says (first email at %s)',
    async (start) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(start) })
      const first = await send()
      vi.setSystemTime(Date.parse(start) + 9 * 60_000)
      expect((await send()).body).toMatchObject({ alreadyQueued: true, queueId: first.body.queueId })
      vi.setSystemTime(Date.parse(start) + 11 * 60_000)
      expect((await send()).body).toMatchObject({ alreadyQueued: false })
      expect(queue()).toHaveLength(2)
      vi.useRealTimers()
    }
  )

  it('finds the email another admin sent', async () => {
    const first = await send({ idempotencyKey: 'click-0001' })
    state.admin = `admin-${++adminNumber}`
    expect((await send()).body).toMatchObject({ alreadyQueued: true, queueId: first.body.queueId })
    expect(queue()).toHaveLength(1)
  })

  it('treats the same click of two admins at the same moment as one email', async () => {
    const mine = send()
    await Promise.resolve()
    const answers = await Promise.all([mine, send()])
    expect(queue()).toHaveLength(1)
    expect(answers.map(({ body }) => body.queueId)).toEqual([queue()[0].id, queue()[0].id])
  })

  it('sends again when the values differ, or when the first email never went out', async () => {
    const certificate = (certificateCode: string) => send({ templateKey: 'achievement.certificate', customVariables: { certificateCode } })
    await certificate('PMA-1')
    await certificate('PMA-2')
    expect(queue()).toHaveLength(2)
    queue()[1].status = 'failed'
    expect((await certificate('PMA-2')).body).toMatchObject({ alreadyQueued: false })
    expect(queue()).toHaveLength(3)
  })

  it('sends again when the caller names a different action', async () => {
    await send({ idempotencyKey: 'click-0001' })
    await send({ idempotencyKey: 'click-0002' })
    expect(queue()).toHaveLength(2)
  })

  it('reports an email the learner site refused to send', async () => {
    learnerRun = async () => {
      queue()[0].status = 'suppressed'
      return Response.json({ success: true, result: {} })
    }
    expect(await send()).toMatchObject({ status: 409, body: { code: 'NOT_DELIVERED', status: 'suppressed' } })
  })
})

describe('values in the email', () => {
  it('creates the sign-in link itself and ignores one from the request', async () => {
    db.authUsers = [{ id: LEARNER, email: 'asha@example.com', email_confirmed_at: null }]
    const { status } = await send({
      templateKey: 'auth.verify_email',
      customVariables: { verificationUrl: 'https://evil.test/x', appUrl: 'https://evil.test', userName: 'Someone else' },
    })
    expect(status).toBe(200)
    expect(variables()).toMatchObject({ appUrl: 'https://learner.test', userName: 'Asha' })
    expect(String(variables().verificationUrl)).toMatch(/^https:\/\/learner\.test\/verify/)
  })

  it('refuses a value the template does not use', async () => {
    const answer = await send({ customVariables: { certificateCode: 'X' } })
    expect(answer).toMatchObject({ status: 400, body: { code: 'UNKNOWN_VARIABLES', unknownVariables: ['certificateCode'] } })
    expect(queue()).toHaveLength(0)
  })

  it('refuses a link to another site', async () => {
    const answer = await send({
      templateKey: 'achievement.portfolio_published',
      customVariables: { portfolioUrl: 'https://evil.test/p/asha' },
    })
    expect(answer).toMatchObject({ status: 400, body: { code: 'INVALID_LINK', invalidLinks: ['portfolioUrl'] } })
  })

  it('names the values that are missing instead of sending sample text', async () => {
    const answer = await send({ templateKey: 'learning.daily_reminder', customVariables: { dueCount: 3 } })
    expect(answer).toMatchObject({
      status: 409,
      body: { code: 'MISSING_VARIABLES', missingVariables: ['currentStreak', 'longestStreak'] },
    })
    expect(queue()).toHaveLength(0)
  })
})

describe('what is refused', () => {
  it.each(['admin.direct_message', 'system.announcement', 'custom.offer'])(
    'refuses %s, which the learner site would drop',
    async (templateKey) => {
      const answer = await send({ templateKey, customVariables: { subject: 'Hi', messageBody: 'Hello' } })
      expect(answer).toMatchObject({ status: 409, body: { code: 'TEMPLATE_NOT_SENDABLE' } })
      expect(queue()).toHaveLength(0)
    }
  )

  it('refuses a password reset and says who can ask for one', async () => {
    const answer = await send({ templateKey: 'auth.password_reset' })
    expect(answer).toMatchObject({ status: 409, body: { code: 'TEMPLATE_NOT_SENDABLE' } })
    expect(answer.body.error).toContain('Only the learner')
    expect(queue()).toHaveLength(0)
  })

  it('refuses while all email is paused', async () => {
    db.tables.system_settings.push({ key: 'email_global_pause', value: { enabled: true } })
    expect(await send()).toMatchObject({ status: 409, body: { code: 'EMAIL_PAUSED' } })
  })

  it('refuses a suppressed address, whatever its capitals', async () => {
    db.tables.users[0].email = 'Asha@Example.com'
    db.tables.email_suppressions.push({ id: uuid(9), email: 'asha@example.com' })
    expect(await send()).toMatchObject({ status: 409, body: { code: 'RECIPIENT_SUPPRESSED' } })
  })

  it('does not call a failed read "account not found"', async () => {
    db.fail('users')
    expect((await send()).status).toBe(500)
    db.failures.clear()
    expect((await send({ targetUserId: uuid(99) })).status).toBe(404)
  })

  it('sends nothing when the audit entry cannot be written', async () => {
    state.auditWorks = false
    expect(await send()).toMatchObject({ status: 503, body: { code: 'AUDIT_FAILED' } })
    expect(queue()).toHaveLength(0)
  })

  it.each([
    [{ targetUserId: 'user-1' }, 'That id is not valid.'],
    [{ templateKey: undefined }, 'targetUserId and templateKey are required'],
  ])('answers 400 for %j', async (body, message) => {
    expect(await send(body)).toMatchObject({ status: 400, body: { error: message } })
  })
})

describe('test emails', () => {
  const test = (body: Record<string, unknown> = {}) =>
    callRoute(testSend, { body: { templateKey: 'auth.welcome', toEmail: 'Admin@Example.com', ...body } })
  const testTemplate = (body: Record<string, unknown>) =>
    callRoute(templateTestSend, { body: { recipientEmail: 'admin@example.com', ...body }, params: { key: 'auth.welcome' } })

  it('sends one with sample data', async () => {
    expect(await test()).toMatchObject({ status: 200, body: { success: true, resendId: 'provider-1' } })
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'admin@example.com', subject: expect.stringMatching(/^\[Test\] /) }))
  })

  it.each([
    ['emails/test-send', test],
    ['templates/[key]/test-send', testTemplate],
  ])('%s cleans the HTML that is not saved yet', async (_route, run) => {
    await run({ bodyHtml: '<p onclick="steal()">Hi {{userName}}</p><script>steal()</script>', subjectLine: 'Hello' })
    const { html } = sendEmail.mock.calls[0][0] as { html: string }
    expect(html).toContain('Aditya')
    expect(html).not.toMatch(/script|onclick/i)
  })

  it('refuses a suppressed address, and refuses when that cannot be checked', async () => {
    db.tables.email_suppressions.push({ id: uuid(9), email: 'admin@example.com' })
    expect(await test()).toMatchObject({ status: 409, body: { code: 'RECIPIENT_SUPPRESSED' } })
    db.fail('email_suppressions')
    expect(await test()).toMatchObject({ status: 503, body: { code: 'CHECK_FAILED' } })
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('reports a provider that refused', async () => {
    sendEmail.mockResolvedValue({ success: false, error: 'quota' })
    expect((await test()).status).toBe(500)
  })

  it('stops after ten a minute', async () => {
    for (let i = 0; i < 10; i++) expect((await test()).status).toBe(200)
    expect(await test()).toMatchObject({ status: 429, body: { code: 'RATE_LIMITED' } })
  })
})
