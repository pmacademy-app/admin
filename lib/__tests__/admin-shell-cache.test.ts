/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// ─── Mocks ───────────────────────────────────────────────────────────────────

const unstableCacheCalls: Array<{ keyParts: unknown; options: unknown }> = []
const revalidateTag = vi.fn()

vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn: (...a: unknown[]) => unknown, keyParts: unknown, options: unknown) => {
    unstableCacheCalls.push({ keyParts, options })
    return fn
  }),
  revalidateTag: (...args: unknown[]) => revalidateTag(...args),
  revalidatePath: vi.fn(),
}))

const requireAdminUser = vi.fn()
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: (req: Request) => requireAdminUser(req),
  logAdminAction: vi.fn().mockResolvedValue(undefined),
}))

const fromCalls: string[] = []
let countErrors: Record<string, unknown> = {}
let clientThrows = false
const COUNTS: Record<string, number> = {
  users: 1,
  fellow_requests: 1,
  builder_contributions: 1,
  notification_events: 9,
  contact_messages: 2,
  testimonials: 3,
  email_queue: 5,
  capstone_submissions: 6,
  user_feedback: 7,
}

/** Four distinct fingerprints over five rows: alerts are groups, not rows. */
const ROWS: Record<string, unknown[]> = {
  system_errors: ['a', 'a', 'b', 'c', 'd'].map((fingerprint, i) => ({
    id: String(i),
    fingerprint,
    status: 'new',
    severity: 'error',
    updated_at: new Date().toISOString(),
  })),
}

vi.mock('@/lib/supabase', () => ({
  createServiceRoleClient: () => {
    if (clientThrows) throw new Error('no client')
    return {
      from: (table: string) => {
        fromCalls.push(table)
        const chain: any = {
          then: (resolve: (v: unknown) => void) =>
            resolve({ data: ROWS[table] ?? null, error: countErrors[table] ?? null, count: COUNTS[table] ?? 0 }),
        }
        for (const method of ['select', 'eq', 'in', 'gte', 'lt', 'lte', 'like', 'order', 'range', 'limit', 'maybeSingle']) {
          chain[method] = () => chain
        }
        return chain
      },
    }
  },
}))

const { AdminConsoleService } = await import('../admin/service')
const { POST: revalidatePost } = await import('../../app/api/admin/cache/revalidate/route')

// The revalidate route is limited to 10 requests per minute per admin, and under vitest the
// limiter (lib/rate-limit.ts) is an in-memory map that lives for the whole file with no reset
// hook. Each test therefore signs in as its own admin, so the tests never share a budget and
// adding requests here cannot start returning 429.
let adminSeq = 0

beforeEach(() => {
  adminSeq += 1
  const ADMIN = { authorized: true, userId: `admin-${adminSeq}`, email: 'admin@prodily.app' }
  unstableCacheCalls.length = 0
  fromCalls.length = 0
  countErrors = {}
  clientThrows = false
  revalidateTag.mockReset()
  requireAdminUser.mockReset().mockResolvedValue(ADMIN)
})

// ─── getConsoleShellContext ──────────────────────────────────────────────────

describe('console shell context', () => {
  it('caches the signals for 30s under the admin-shell tag with a stable key', async () => {
    await AdminConsoleService.getConsoleShellContext()

    expect(unstableCacheCalls).toHaveLength(1)
    // 'v3' is the payload version cacheWithMaxAge puts in front of every key.
    expect(unstableCacheCalls[0].keyParts).toEqual(['v3', 'admin-ops-signals'])
    expect(unstableCacheCalls[0].options).toEqual({ revalidate: 30, tags: ['admin-shell'] })
  })

  it('adds each source to its sidebar badge and counts error groups, not rows', async () => {
    const ctx = await AdminConsoleService.getConsoleShellContext()

    expect(ctx.badges).toEqual({
      '/admin/system': 4,
      '/admin/communications': 2 + 5,
      '/admin/moderation': 3 + 6 + 7 + 1,
      '/admin/builders': 1,
    })
    expect(ctx.attentionTotal).toBe(29)
    expect(ctx.attentionItems.map((item) => item.id)).toEqual([
      'system-alerts',
      'failed-emails',
      'contact-messages',
      'pending-capstones',
      'pending-testimonials',
      'new-feedback',
      'fellow-requests',
      'new-builders',
    ])
  })

  it('keeps the counts that came back when one read fails, and stops claiming all is well', async () => {
    countErrors = { system_errors: { message: 'boom' } }

    const ctx = await AdminConsoleService.getConsoleShellContext()

    expect(ctx.systemStatus).not.toBe('healthy')
    expect(ctx.badges['/admin/communications']).toBe(7)
    expect(ctx.attentionItems.map((item) => item.id)).not.toContain('system-alerts')
  })

  it('hides Builders when its table does not exist, without calling that a failure', async () => {
    countErrors = { builder_contributions: { code: 'PGRST205', message: "Could not find the table 'public.builder_contributions' in the schema cache" } }

    const ctx = await AdminConsoleService.getConsoleShellContext()

    expect(ctx.buildersAvailable).toBe(false)
    expect(ctx.attentionItems.map((item) => item.id)).not.toContain('new-builders')
    expect(ctx.attentionTotal).toBe(28)
  })

  it('reports the platform down when the client cannot be created', async () => {
    clientThrows = true

    const ctx = await AdminConsoleService.getConsoleShellContext()

    expect(ctx.systemStatus).toBe('down')
    expect(ctx.attentionItems).toEqual([])
    expect(ctx.attentionTotal).toBe(0)
  })

  it('never calls request-scoped APIs inside the cached loader', () => {
    const source = readFileSync(path.resolve(import.meta.dirname, '../admin/ops-signals.ts'), 'utf8')

    expect(source).toContain('createServiceRoleClient()')
    expect(source).not.toMatch(/\bcookies\s*\(/)
    expect(source).not.toMatch(/\bheaders\s*\(/)
  })
})

// ─── Mutation routes ─────────────────────────────────────────────────────────

describe('B4 — mutations that change a shell count expire admin-shell', () => {
  const API_DIR = path.resolve(import.meta.dirname, '../../app/api/admin')
  const ROUTES = [
    'capstones/[id]/review',
    'feedback/[id]',
    'contact',
    'contact/bulk',
    'feedback/bulk',
    'emails/queue',
    'emails/queue/retry-all',
    'emails/queue/retry-selected',
    'emails/queue/[id]/retry',
    'system/errors',
    'fellow-requests/[id]',
  ]

  it.each(ROUTES)('%s calls revalidateAdminShell()', (route) => {
    const source = readFileSync(path.join(API_DIR, route, 'route.ts'), 'utf8')

    expect(source).toContain("import { revalidateAdminShell } from '@/lib/admin/cache-tags'")
    expect(source).toMatch(/\brevalidateAdminShell\(\)/)
  })
})

// ─── POST /api/admin/cache/revalidate ────────────────────────────────────────

function revalidateReq(body: unknown) {
  return new NextRequest('https://prodily.app/api/admin/cache/revalidate', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}
const noParams = () => ({ params: Promise.resolve({}) })

describe('B4 — POST /api/admin/cache/revalidate', () => {
  it.each(['admin-dashboard', 'admin-analytics', 'admin-shell', 'admin-automations'])(
    'expires the allowlisted tag %s immediately',
    async (tag) => {
      const res = await revalidatePost(revalidateReq({ tag }), noParams())

      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ success: true, tag })
      expect(revalidateTag).toHaveBeenCalledTimes(1)
      expect(revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 })
    }
  )

  it.each([{ tag: 'system_settings' }, { tag: 'testimonials' }, { tag: 42 }, {}, 'not json'])(
    'rejects an unknown or missing tag (%j) with 400',
    async (body) => {
      const res = await revalidatePost(revalidateReq(body), noParams())

      expect(res.status).toBe(400)
      expect(revalidateTag).not.toHaveBeenCalled()
    }
  )

  it('names the allowed tags in the 400 for an unknown tag', async () => {
    const res = await revalidatePost(revalidateReq({ tag: 'system_settings' }), noParams())

    expect(JSON.stringify(await res.json())).toContain(
      'tag must be one of: admin-dashboard, admin-analytics, admin-shell, admin-automations, ' +
        'admin-curriculum, admin-activation-funnel, admin-experiment-readout, leaderboard.'
    )
  })

  it('declares its body schema and response contract', () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, '../../app/api/admin/cache/revalidate/route.ts'),
      'utf8'
    )
    expect(source).toMatch(/body:\s*revalidateBodySchema/)
    expect(source).toContain('AdminCacheRevalidateResponse')
    expect(source).not.toContain('request.json()')
  })

  it('is rate limited to 10 per minute per admin, and logs an unexpected failure', () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, '../../app/api/admin/cache/revalidate/route.ts'),
      'utf8'
    )
    const config = source.slice(source.indexOf('withRoute('), source.indexOf('async ({ actor, body })'))

    expect(config).toMatch(/rateLimit:\s*\[/)
    expect(config).toMatch(/actor\.kind === 'admin' \? `admin_cache_revalidate_\$\{actor\.userId\}` : null/)
    expect(config).toMatch(/limit:\s*10,/)
    expect(config).toMatch(/windowMs:\s*60 \* 1000/)
    expect(source).toMatch(/console\.error\('\[API POST \/api\/admin\/cache\/revalidate\] Error:', error\)/)
  })

  it('answers 429 after ten requests from one admin, and not before', async () => {
    for (let i = 0; i < 10; i += 1) {
      const res = await revalidatePost(revalidateReq({ tag: 'admin-shell' }), noParams())
      expect(res.status, `request ${i + 1}`).toBe(200)
    }

    const res = await revalidatePost(revalidateReq({ tag: 'admin-shell' }), noParams())

    expect(res.status).toBe(429)
    expect(revalidateTag).toHaveBeenCalledTimes(10)
  })

  it('refuses an authenticated non-admin with 403', async () => {
    requireAdminUser.mockResolvedValue({
      authorized: false,
      error: 'Access denied: Admin privileges required',
      statusCode: 403,
    })

    const res = await revalidatePost(revalidateReq({ tag: 'admin-shell' }), noParams())

    expect(res.status).toBe(403)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it('refuses an unauthenticated caller with 401', async () => {
    requireAdminUser.mockResolvedValue({
      authorized: false,
      error: 'Authentication required',
      statusCode: 401,
    })

    const res = await revalidatePost(revalidateReq({ tag: 'admin-shell' }), noParams())

    expect(res.status).toBe(401)
    expect(revalidateTag).not.toHaveBeenCalled()
  })
})
