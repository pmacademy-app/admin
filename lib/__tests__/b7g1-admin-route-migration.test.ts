import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const requireAdminUser = vi.fn()
const logAdminAction = vi.fn()

vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: (req: Request) => requireAdminUser(req),
  logAdminAction: (...args: unknown[]) => logAdminAction(...args),
}))

const cancelBroadcast = vi.fn()
vi.mock('@/lib/admin/broadcast-service', () => ({
  BroadcastService: { cancelBroadcast: (id: string) => cancelBroadcast(id) },
}))

const { POST: cancelPost } = await import(
  '../../app/api/admin/emails/broadcasts/[id]/cancel/route'
)

const ADMIN = { authorized: true, userId: 'admin-1', email: 'admin@prodily.app' }
const BROADCAST_ID = '00000000-0000-4000-8000-000000000001'
const URL_ = `https://prodily.app/api/admin/emails/broadcasts/${BROADCAST_ID}/cancel`

function req() {
  return new NextRequest(URL_, { method: 'POST' })
}

function ctx() {
  return { params: Promise.resolve({ id: BROADCAST_ID }) }
}

beforeEach(() => {
  requireAdminUser.mockReset().mockResolvedValue(ADMIN)
  logAdminAction.mockReset().mockResolvedValue(undefined)
  cancelBroadcast.mockReset().mockResolvedValue({ stoppedEmails: 0, inFlightEmails: 0 })
})

describe('B7-G1 — the admin actor policy', () => {
  it('runs the handler for an authenticated admin', async () => {
    const res = await cancelPost(req(), ctx())

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      success: true,
      stoppedEmails: 0,
      inFlightEmails: 0,
      message: 'Broadcast cancelled. No emails were waiting.',
    })
  })

  it('refuses an authenticated non-admin with 403 and the canonical code', async () => {
    requireAdminUser.mockResolvedValue({
      authorized: false,
      error: 'Access denied: Admin privileges required',
      statusCode: 403,
    })

    const res = await cancelPost(req(), ctx())
    const body = await res.json()

    expect(res.status).toBe(403)
    expect(body.code).toBe('FORBIDDEN')
    expect(cancelBroadcast).not.toHaveBeenCalled()
  })

  it('refuses an unauthenticated caller with 401', async () => {
    requireAdminUser.mockResolvedValue({
      authorized: false,
      error: 'Authentication required',
      statusCode: 401,
    })

    const res = await cancelPost(req(), ctx())

    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('UNAUTHORIZED')
  })

  it('does not disclose the guard\'s internal denial reason', async () => {
    requireAdminUser.mockResolvedValue({
      authorized: false,
      error: 'Access denied: Admin privileges required',
      statusCode: 403,
    })

    const body = await (await cancelPost(req(), ctx())).json()

    expect(JSON.stringify(body)).not.toContain('Admin privileges required')
  })

  it('still re-reads is_admin from the database through the existing guard', async () => {
    await cancelPost(req(), ctx())

    // resolveActor delegates rather than reimplementing, so the guard's
    // service-role re-read of users.is_admin is unchanged.
    expect(requireAdminUser).toHaveBeenCalledTimes(1)
  })
})

describe('B7-G1 — audit logging is intact', () => {
  it('records the admin action with the resolved admin identity', async () => {
    await cancelPost(req(), ctx())

    expect(logAdminAction).toHaveBeenCalledWith(
      'admin-1',
      'admin@prodily.app',
      'CANCEL_BROADCAST',
      'email_broadcasts',
      BROADCAST_ID,
      { stoppedEmails: 0, inFlightEmails: 0 }
    )
  })

  it('does not record an admin action when the caller is refused', async () => {
    requireAdminUser.mockResolvedValue({ authorized: false, statusCode: 403, error: 'nope' })

    await cancelPost(req(), ctx())

    // The denial audit row is written by requireAdminUser itself, which
    // resolveActor still calls — it is not this route's job.
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it('resolves the dynamic route param through the wrapper', async () => {
    await cancelPost(req(), ctx())

    expect(cancelBroadcast).toHaveBeenCalledWith(BROADCAST_ID)
  })
})

describe('B7-G1 — admin error detail is still surfaced (D-02)', () => {
  it('returns the underlying failure text rather than generic copy', async () => {
    cancelBroadcast.mockRejectedValue(new Error('duplicate key value violates unique constraint'))

    const res = await cancelPost(req(), ctx())
    const body = await res.json()

    expect(res.status).toBe(500)
    // Admins deliberately keep the diagnostic: a refused operation is actionable
    // with the database error and useless as "something went wrong".
    expect(body.error).toContain('duplicate key value violates unique constraint')
  })

  it('still redacts credentials out of that detail', async () => {
    cancelBroadcast.mockRejectedValue(
      new Error('connect failed for postgresql://user:hunter2@db.internal:5432/app')
    )

    const body = await (await cancelPost(req(), ctx())).json()

    expect(body.error).not.toContain('hunter2')
  })

  it('keeps every G1 route on admin error detail rather than the generic envelope', () => {
    const API_DIR = path.resolve(import.meta.dirname, '../../app/api/admin')
    const routes = ['emails', 'notifications', 'announcements'].flatMap((group) =>
      readdirSync(path.join(API_DIR, group), { recursive: true, encoding: 'utf8' })
        .filter((file) => path.basename(file) === 'route.ts')
        .map((file) => readFileSync(path.join(API_DIR, group, file), 'utf8'))
    )

    expect(routes.length).toBeGreaterThan(0)
    for (const source of routes) {
      expect(source).not.toContain('requireAdminUser')
      // The admin domain makes withRoute answer with adminErrorMessage, one entry per handler.
      const handlers = source.split('= withRoute(').length - 1
      expect(source.split("domain: 'admin'").length - 1).toBe(handlers)
    }
  })
})

describe('B7-G1 — migration scope', () => {
  const API_DIR = path.resolve(import.meta.dirname, '../../app/api')

  function routeFilesImporting(needle: string): string[] {
    const hits: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry)
        if (statSync(full).isDirectory()) walk(full)
        else if (entry === 'route.ts' && readFileSync(full, 'utf8').includes(needle)) {
          hits.push(path.relative(API_DIR, full).split(path.sep).join('/'))
        }
      }
    }
    walk(API_DIR)
    return hits.sort()
  }

  const migrated = routeFilesImporting('@/lib/api/with-route')

  it('migrates exactly the 36 G1 admin routes', () => {
    const g1 = migrated.filter((f) => /^admin\/(emails|notifications|announcements)\//.test(f))

    expect(g1).toHaveLength(36)
  })

  /**
   * B7-G2 has since migrated the remaining admin groups, so "G2 is untouched" is
   * obsolete by design. What still has to hold is that G1's own 36 stayed migrated
   * and that G2 did not shrink G1 — asserted above and below.
   */
  it('leaves every earlier wave intact', () => {
    // Admin split: this repo hosts no cron or settings routes, and only the four auth routes
    // an admin needs (login, logout, refresh, session).
    expect(migrated.filter((f) => f.startsWith('cron/'))).toHaveLength(0)
    expect(migrated.filter((f) => f.startsWith('auth/'))).toHaveLength(4)
    expect(migrated.filter((f) => f.startsWith('settings/'))).toHaveLength(0)
  })

  /**
   * This suite used to assert the global total as well, on the rule that the newest
   * wave owns it. B7-E and B7-G2 have since landed, so ownership moved with them:
   * `b7h-wrapper-enforcement.test.ts` now pins the exact global inventory and the
   * complete exemption list. The four per-group assertions above stay here because
   * they are G1's own scope and no later wave may disturb them.
   */
})
