/**
 * DELETE and POST /api/admin/users/[id]: deleting an account and resetting progress.
 * Each needs the person's email typed back, a working rate limiter, and an audit row that is
 * written before anything is removed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

let db: CappedDb
const limiter = vi.hoisted(() => vi.fn())
const strictAudit = vi.hoisted(() => vi.fn())
const audit = vi.hoisted(() => vi.fn())
const resetProgress = vi.hoisted(() => vi.fn())
const deleteAccount = vi.hoisted(() => vi.fn())
const revalidateLearner = vi.hoisted(() => vi.fn())
const steps: string[] = []

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: vi.fn(async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.test' })),
  logAdminAction: audit,
  logAdminActionStrict: strictAudit,
}))
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  evaluatePersistentRateLimit: limiter,
}))
vi.mock('@/lib/settings/settings-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/settings/settings-service')>()),
  resetProgress,
  deleteAccount,
}))
vi.mock('@/lib/learner-revalidate', () => ({ revalidateLearner }))
vi.mock('@/lib/leaderboard-db', () => ({ invalidateLeaderboardCache: vi.fn() }))
vi.mock('@/lib/monitoring/logger', () => ({ logSystemError: vi.fn() }))

const { DELETE, POST } = await import('@/app/api/admin/users/[id]/route')
const { ProgressResetError } = await import('@/lib/settings/settings-service')

const user = (id: string, extra: FakeRow = {}): FakeRow => ({
  id,
  email: `${id}@Example.test`,
  username: id,
  is_admin: false,
  ...extra,
})

const call = (handler: typeof DELETE | typeof POST, method: string, id: string, body: unknown) =>
  handler(
    new NextRequest(`http://localhost:3000/api/admin/users/${id}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) } as never
  )
const remove = (id: string, body: unknown) => call(DELETE, 'DELETE', id, body)
const reset = (id: string, body: unknown) => call(POST, 'POST', id, body)

beforeEach(() => {
  steps.length = 0
  db = new CappedDb({ users: [user('ann'), user('boss', { is_admin: true }), user('admin-1', { is_admin: true })] })
  vi.spyOn(db.auth.admin, 'deleteUser').mockImplementation(async (id: string) => {
    steps.push(`delete ${id}`)
    return { data: null, error: null }
  })
  limiter.mockReset().mockResolvedValue({ success: true, remaining: 5, resetInMs: 0 })
  strictAudit.mockReset().mockImplementation(async (_id: string, _email: string, action: string) => {
    steps.push(`audit ${action}`)
    return true
  })
  audit.mockReset().mockResolvedValue(true)
  resetProgress.mockReset().mockImplementation(async (_db: unknown, id: string, scope: string) => {
    steps.push(`reset ${id} ${scope}`)
  })
  deleteAccount.mockReset().mockResolvedValue(undefined)
  revalidateLearner.mockReset().mockResolvedValue('sent')
})

/** The three actions, each with a body that is right apart from the email. */
const ACTIONS = [
  ['delete', (confirmEmail: unknown) => remove('ann', { confirmEmail })],
  ['reset_progress', (confirmEmail: unknown) => reset('ann', { action: 'reset_progress', confirmEmail })],
  ['reset_module', (confirmEmail: unknown) => reset('ann', { action: 'reset_module', moduleSlug: 'growth', confirmEmail })],
] as const

describe.each(ACTIONS)('%s', (_name, run) => {
  it.each([undefined, '', 'someone.else@example.test'])('refuses when the typed email is %j', async (typed) => {
    const response = await run(typed)
    expect(response.status).toBe(400)
    expect(steps).toEqual([])
  })

  it('accepts the email whatever its case, and writes the audit row first', async () => {
    const response = await run(' ANN@example.test ')
    expect(response.status).toBe(200)
    expect(steps).toHaveLength(2)
    expect(steps[0]).toMatch(/^audit /)
  })

  it('does nothing when the audit row cannot be written', async () => {
    strictAudit.mockResolvedValue(false)
    const response = await run('ann@example.test')
    expect(response.status).toBe(503)
    expect((await response.json()).error).toContain('could not be recorded')
    expect(steps).toEqual([])
  })

  it('is limited per admin, and refuses when the limiter is down', async () => {
    limiter.mockResolvedValue({ success: false, remaining: 0, resetInMs: 1000 })
    const response = await run('ann@example.test')
    expect(response.status).toBe(429)
    expect(steps).toEqual([])
    const [key, options] = limiter.mock.calls[0]
    expect(key).toContain('admin-1')
    expect(options).toMatchObject({ failClosed: true })
  })
})

describe('delete', () => {
  it('refuses the acting admin and any other admin', async () => {
    expect((await remove('admin-1', { confirmEmail: 'admin-1@example.test' })).status).toBe(400)
    expect((await remove('boss', { confirmEmail: 'boss@example.test' })).status).toBe(403)
    expect(steps).toEqual([])
  })

  it('answers 404 for an unknown person and 500 when the person cannot be read', async () => {
    expect((await remove('nobody', { confirmEmail: 'nobody@example.test' })).status).toBe(404)
    db.failing.set('users', { message: 'connection reset' })
    expect((await remove('ann', { confirmEmail: 'ann@example.test' })).status).toBe(500)
    expect(steps).toEqual([])
  })

  it('records that a deletion failed after its audit row was written', async () => {
    vi.spyOn(db.auth.admin, 'deleteUser').mockResolvedValue({ data: null, error: { message: 'down' } } as never)
    const response = await remove('ann', { confirmEmail: 'ann@example.test' })
    expect(response.status).toBe(500)
    expect(audit).toHaveBeenCalledWith(
      'admin-1',
      'admin@example.test',
      'admin_user_deleted',
      'user',
      'ann',
      expect.objectContaining({ outcome: 'failed' })
    )
  })
})

describe('after a reset', () => {
  const run = () => reset('ann', { action: 'reset_module', moduleSlug: 'growth', confirmEmail: 'ann@example.test' })
  const purged = () => revalidateLearner.mock.calls.flatMap(([input]) => input.paths as string[])

  it('takes the deleted capstones off the public portfolio, not only out of the academy', async () => {
    const body = await (await run()).json()
    expect(purged()).toEqual(expect.arrayContaining(['/academy', '/p/ann', '/p/ann/capstones/metrics', '/api/og/portfolio/ann']))
    // The learner site refuses a purge of more than 50 paths.
    for (const [input] of revalidateLearner.mock.calls) expect(input.paths.length).toBeLessThanOrEqual(50)
    expect(body).toMatchObject({ success: true, learnerCachePurged: true })
  })

  it.each(['failed', 'skipped'])('says so when the pages could not be refreshed: %s', async (result) => {
    revalidateLearner.mockResolvedValue(result)
    const response = await run()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, learnerCachePurged: false })
  })

  it('works for a person without a username', async () => {
    db.tables.users[0].username = null
    expect((await run()).status).toBe(200)
    expect(purged().some((path) => path.startsWith('/p/'))).toBe(false)
  })

  it('says what was cleared and what was not when it stopped partway', async () => {
    resetProgress.mockRejectedValue(new ProgressResetError(new Error('secret db text'), ['lesson progress', 'capstones'], ['badges']))
    const response = await run()
    expect(response.status).toBe(500)

    const body = await response.json()
    expect(body).toMatchObject({
      success: false,
      code: 'RESET_INCOMPLETE',
      cleared: ['lesson progress', 'capstones'],
      notCleared: ['badges'],
    })
    expect(body.error).toBe(
      'The reset stopped before it finished. Cleared: lesson progress, capstones. Not cleared: badges. It is safe to run it again.'
    )
    // What was cleared must not stay public either.
    expect(purged()).toContain('/p/ann')
    expect(audit).toHaveBeenCalledWith(
      'admin-1',
      'admin@example.test',
      'admin_reset_module',
      'user',
      'ann',
      expect.objectContaining({ outcome: 'failed', cleared: ['lesson progress', 'capstones'], notCleared: ['badges'] })
    )
  })
})

describe('reset_module', () => {
  it.each(['a', '%', 'all', 'metrics', 'nonsense', '', undefined, 3])('refuses the module %j', async (moduleSlug) => {
    const response = await reset('ann', { action: 'reset_module', moduleSlug, confirmEmail: 'ann@example.test' })
    expect(response.status).toBe(400)
    expect(resetProgress).not.toHaveBeenCalled()
  })

  it('resets exactly the module that was asked for', async () => {
    await reset('ann', { action: 'reset_module', moduleSlug: 'growth', confirmEmail: 'ann@example.test' })
    expect(resetProgress).toHaveBeenCalledWith(expect.anything(), 'ann', 'growth')
  })
})
