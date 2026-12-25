import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// Admin R6 C2: the admin lifecycle preview asks the learner site's lifecycle job for a dry run.
// It must never ask for a real run, and a failure must read as a failure, not as zeros.

const mocks = vi.hoisted(() => ({
  requireAdminUser: vi.fn(),
  buckets: new Map<string, number>(),
}))

// A per-key counter standing in for the persistent limiter, reset before each test.
vi.mock('@/lib/rate-limit', () => ({
  evaluatePersistentRateLimit: vi.fn(async (key: string, opts: { limit: number; windowMs: number }) => {
    const used = (mocks.buckets.get(key) ?? 0) + 1
    mocks.buckets.set(key, used)
    return { success: used <= opts.limit, remaining: Math.max(0, opts.limit - used), resetInMs: opts.windowMs }
  }),
}))
vi.mock('@/lib/monitoring/logger', () => ({ logSystemError: vi.fn() }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: (req: Request) => mocks.requireAdminUser(req),
  logAdminAction: vi.fn(),
}))

const { POST } = await import('../../app/api/admin/automations/lifecycle-preview/route')

const ADMIN = { authorized: true, userId: 'admin-1', email: 'admin@prodily.app' }

const preview = (query = '?force=true') =>
  POST(new NextRequest(`https://prodily.app/api/admin/automations/lifecycle-preview${query}`, { method: 'POST' }), {
    params: Promise.resolve({}),
  })

const ANSWER = {
  success: true,
  dryRun: true,
  lifecycleQueued: 4,
  queuedBySequence: { 'lifecycle.d1_never_started': 4, 'lifecycle.streak_at_risk': 9 },
  switchedOff: ['lifecycle.streak_at_risk'],
  complete: false,
  skippedFrequencyCapped: 2,
  pagesSkipped: 0,
  proofNudges: { dryRun: true, sent: { 'nudge.portfolio_ready': 2 }, heldOut: 0, pagesSkipped: 1 },
}

const fetchMock = vi.fn()
const realFetch = global.fetch
const savedSecret = process.env.CRON_SECRET
const answers = (body: unknown, status = 200) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }))

beforeEach(() => {
  mocks.buckets.clear()
  mocks.requireAdminUser.mockReset().mockResolvedValue(ADMIN)
  fetchMock.mockReset()
  answers(ANSWER)
  global.fetch = fetchMock as unknown as typeof fetch
  process.env.LEARNER_SITE_URL = 'https://learner.example.com'
  process.env.CRON_SECRET = 'cron-secret-for-tests'
})

afterEach(() => {
  global.fetch = realFetch
  delete process.env.LEARNER_SITE_URL
  process.env.CRON_SECRET = savedSecret
})

const calledUrl = () => String(fetchMock.mock.calls[0][0])

describe('POST /api/admin/automations/lifecycle-preview', () => {
  it('asks the learner site for a forced dry run and passes its counts on', async () => {
    const res = await preview()

    expect(res.status).toBe(200)
    expect(calledUrl()).toBe('https://learner.example.com/api/cron/lifecycle?dryRun=true&force=true')
    expect(await res.json()).toEqual({
      success: true,
      dryRun: true,
      force: true,
      queuedBySequence: ANSWER.queuedBySequence,
      nudges: { 'nudge.portfolio_ready': 2 },
      switchedOff: ['lifecycle.streak_at_risk'],
      complete: false,
      skippedFrequencyCapped: 2,
      pagesSkipped: 1,
    })
  })

  it.each(['?dryRun=false', '?force=false&dryRun=false', ''])('always asks for a dry run (%s)', async (query) => {
    await preview(query)

    expect(calledUrl()).toBe('https://learner.example.com/api/cron/lifecycle?dryRun=true')
  })

  it('reads the answer of an older learner site without the new fields', async () => {
    answers({
      success: true,
      dryRun: true,
      queuedBySequence: { 'lifecycle.d1_never_started': 3 },
      pagesSkipped: 0,
      proofNudges: { sent: { 'nudge.fellow_eligible': 1 }, heldOut: 2, pagesSkipped: 0 },
    })

    const body = await (await preview()).json()

    expect(body).toMatchObject({ switchedOff: [], complete: true, skippedFrequencyCapped: 0, pagesSkipped: 0 })
  })

  it.each([
    ['paused', () => answers({ success: true, isGlobalPause: true, lifecycleQueued: 0 }), 409, /paused/],
    ['rejected', () => answers({ error: 'secret detail' }, 401), 502, /refused the request \(error 401\)/],
    ['not dry', () => answers({ ...ANSWER, dryRun: false }), 502, /does not understand/],
    ['unexpected body', () => answers({ ok: true }), 502, /does not understand/],
    ['unreachable', () => fetchMock.mockRejectedValue(new TypeError('fetch failed')), 502, /could not be reached/],
    ['timed out', () => fetchMock.mockRejectedValue(new DOMException('slow', 'TimeoutError')), 504, /took too long/],
    ['not configured', () => delete process.env.CRON_SECRET, 503, /not connected to the learner site/],
    [
      'nobody read',
      () => answers({ ...ANSWER, queuedBySequence: { 'lifecycle.d1_never_started': 0 }, proofNudges: { sent: {} } }),
      502,
      /could not read all learners/,
    ],
  ])('answers with an error, not zeros, when the learner site is %s', async (_name, arrange, status, message) => {
    arrange()

    const res = await preview()
    const body = await res.json()

    expect(res.status).toBe(status)
    expect(body.error).toMatch(message)
    expect(JSON.stringify(body)).not.toContain('secret detail')
    expect(body).not.toHaveProperty('queuedBySequence')
  })

  it('refuses a non-admin with 403 and calls nothing', async () => {
    mocks.requireAdminUser.mockResolvedValue({ authorized: false, error: 'Access denied', statusCode: 403 })

    expect((await preview()).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('allows two previews per admin per minute, then answers 429', async () => {
    expect((await preview()).status).toBe(200)
    expect((await preview()).status).toBe(200)
    expect((await preview()).status).toBe(429)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // The bucket is per admin.
    mocks.requireAdminUser.mockResolvedValue({ ...ADMIN, userId: 'admin-2' })
    expect((await preview()).status).toBe(200)
  })
})
