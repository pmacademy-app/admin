import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb } from './helpers/capped-db-fake'

/**
 * SYS-24: a cleanup started by hand only counts what it would remove, but the answer looked like
 * a finished cleanup. SYS-23: a search that failed looked like a search without results.
 */

const { state, audit, triggerLearnerCron } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  audit: vi.fn(async (...args: unknown[]) => args.length > 0),
  triggerLearnerCron: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction: audit,
  logAdminActionStrict: audit,
}))
vi.mock('@/lib/admin/cron-trigger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/cron-trigger')>()),
  triggerLearnerCron,
}))
vi.mock('@/lib/monitoring/logger', () => ({ logErrorReport: vi.fn(async () => 'err-1') }))
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  evaluatePersistentRateLimit: async () => ({ success: true, remaining: 5, resetInMs: 0 }),
}))

import { GET as search } from '@/app/api/admin/search/route'
import { POST as runJob } from '@/app/api/admin/system/cron/[name]/route'

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>

async function call(handler: unknown, path: string, method: string, params: Record<string, string> = {}) {
  const response = await (handler as Handler)(
    new Request(`http://localhost:3000${path}`, { method, headers: { origin: 'http://localhost:3000' } }),
    { params: Promise.resolve(params) }
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}
const run = (name: string) => call(runJob, `/api/admin/system/cron/${name}`, 'POST', { name })
const find = (query: string) => call(search, `/api/admin/search?q=${encodeURIComponent(query)}`, 'GET')

beforeEach(() => {
  vi.clearAllMocks()
  audit.mockResolvedValue(true)
  triggerLearnerCron.mockResolvedValue({ ok: true, status: 200, body: { success: true } })
  state.db = new CappedDb({ users: [], certificates: [], contact_messages: [] })
})

describe('running a job by hand', () => {
  it('says that a cleanup deleted nothing', async () => {
    triggerLearnerCron.mockResolvedValue({ ok: true, status: 200, body: { success: true, dryRun: true, retention: {} } })
    expect((await run('cleanup')).body).toMatchObject({
      success: true,
      job: 'cleanup',
      dryRun: true,
      message: 'This was a test run. Nothing was deleted.',
    })
  })

  it('does not call another job a test run', async () => {
    expect((await run('process-email-queue')).body).toMatchObject({ dryRun: false, message: 'The job finished.' })
  })

  it('passes on why a switched-off job did nothing', async () => {
    triggerLearnerCron.mockResolvedValue({ ok: true, status: 200, body: { success: true, isGlobalPause: true, message: 'paused' } })
    expect((await run('lifecycle')).body.message).toBe('The job is switched off or all email is paused, so nothing was sent.')
  })

  it('does not report a job that failed inside a 200 answer as finished', async () => {
    triggerLearnerCron.mockResolvedValue({ ok: true, status: 200, body: { success: false, error: 'column x does not exist' } })
    const result = await run('daily-reminder')
    expect(result).toMatchObject({ status: 502, body: { success: false, code: 'CRON_RUN_FAILED' } })
    expect(result.body.error).not.toContain('column x')
  })

  it.each([
    [{ ok: false, reason: 'request_failed', timedOut: true }, 504, 'CRON_STILL_RUNNING'],
    [{ ok: false, reason: 'request_failed' }, 502, 'CRON_RUN_FAILED'],
    [{ ok: false, reason: 'rejected', status: 500 }, 502, 'CRON_RUN_FAILED'],
    [{ ok: false, reason: 'not_configured' }, 503, 'CRON_NOT_CONFIGURED'],
  ])('explains %j in plain words', async (outcome, status, code) => {
    triggerLearnerCron.mockResolvedValue(outcome)
    const result = await run('weekly-recap')
    expect(result).toMatchObject({ status, body: { success: false, code } })
    expect(result.body.error).not.toMatch(/_|undefined/)
    expect(audit).toHaveBeenLastCalledWith('admin-1', 'admin@example.com', 'cron_run_failed', 'cron', 'weekly-recap', expect.anything())
  })

  it('does not start a job that could not be recorded', async () => {
    audit.mockResolvedValue(false)
    expect(await run('weekly-recap')).toMatchObject({ status: 503, body: { code: 'AUDIT_FAILED' } })
    expect(triggerLearnerCron).not.toHaveBeenCalled()
  })

  it('knows only the jobs on the list', async () => {
    expect((await run('drop-tables')).status).toBe(400)
    expect(audit).not.toHaveBeenCalled()
  })
})

describe('quick search', () => {
  const learner = { id: 'u1', name: 'Asha Rao', email: 'asha@example.com', username: 'asha', is_admin: false }

  it.each(['users', 'certificates', 'contact_messages'])('is an error when %s cannot be searched', async (table) => {
    state.db.tables.users = [learner]
    state.db.failing.set(table, { message: 'canceling statement due to statement timeout' })
    const result = await find('asha')
    expect(result).toMatchObject({ status: 500, body: { success: false, code: 'ADMIN_SEARCH_FAILED' } })
    expect(result.body.results).toBeUndefined()
    expect(result.body.error).toBe('The search did not finish. Try again in a minute.')
  })

  it('links a message to the tab that shows it', async () => {
    state.db.tables.contact_messages = [{ id: 'm1', subject: 'Refund', name: 'Asha', email: 'asha@example.com', status: 'new' }]
    const { body } = await find('refund')
    const { communications } = body.results as { communications: Array<{ href: string }> }
    expect(communications[0].href).toBe('/admin/communications?tab=contact')
  })

  it('returns nothing for one letter and refuses a very long search', async () => {
    state.db.tables.users = [learner]
    expect((await find('a')).body).toMatchObject({ success: true, total: 0 })
    expect((await find('a'.repeat(101))).status).toBe(400)
  })
})
