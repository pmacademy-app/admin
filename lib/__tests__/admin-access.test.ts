import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Who may use the console, and what is recorded about it (SEC-7, SYS-10).
 * A failed read of `users.is_admin` refuses access without claiming the account lacks it.
 */

const db = vi.hoisted(() => ({
  user: { data: null, error: null } as { data: unknown; error: unknown },
  auditError: null as unknown,
  auditRows: [] as Array<Record<string, unknown>>,
}))
const logFailure = vi.hoisted(() => vi.fn<(failure: { operation: string }) => Promise<void>>(async () => {}))

const client = vi.hoisted(() => () => ({
  from: (table: string) => ({
    select: () => ({
      eq: () => ({ single: async () => db.user, maybeSingle: async () => db.user }),
    }),
    insert: async (row: Record<string, unknown>) => {
      if (table === 'admin_audit_logs' && !db.auditError) db.auditRows.push(row)
      return { error: db.auditError }
    },
  }),
}))

vi.mock('@/lib/supabase', () => ({
  createServiceRoleClient: client,
  createAuthenticatedServerClient: client,
}))
vi.mock('@/lib/auth', () => ({
  getAuthenticatedUserFromRequest: async () => ({ id: 'usr-1', email: 'owner@example.com' }),
  getServerUser: async () => ({ id: 'usr-1', email: 'owner@example.com', user_metadata: {} }),
}))
vi.mock('@/lib/admin/route-failure', () => ({ logAdminRouteFailure: logFailure }))
vi.mock('@/lib/admin/service', () => ({
  AdminConsoleService: {
    getConsoleShellContext: async () => ({ badges: {}, attentionItems: [], systemStatus: null, buildersAvailable: true }),
  },
}))
vi.mock('@/components/admin/shell/AdminConsoleShell', () => ({ AdminConsoleShell: () => null }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'access-token' }) }) }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))

import { logAdminAction, logAdminActionStrict, requireAdminUser } from '@/lib/admin/guard'
import { withRoute } from '@/lib/api/with-route'

const request = () => new Request('http://localhost:3000/api/admin/summary')

beforeEach(() => {
  db.user = { data: { is_admin: true, email: 'owner@example.com' }, error: null }
  db.auditError = null
  db.auditRows = []
  logFailure.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('requireAdminUser', () => {
  it('answers 503 and audits nothing when the admin flag cannot be read', async () => {
    db.user = { data: null, error: { code: '57P03', message: 'database unavailable' } }

    const result = await requireAdminUser(request())

    expect(result).toMatchObject({ authorized: false, statusCode: 503 })
    expect(db.auditRows).toEqual([])
  })

  it('still denies and audits an account that has no users row', async () => {
    db.user = { data: null, error: { code: 'PGRST116', message: 'no rows' } }

    expect(await requireAdminUser(request())).toMatchObject({ authorized: false, statusCode: 403 })
    expect(db.auditRows).toEqual([expect.objectContaining({ action: 'access_denied' })])
  })

  it('reaches the caller of an admin route as a 503, never as a 401 or 403', async () => {
    db.user = { data: null, error: { code: '57P03', message: 'database unavailable' } }
    const handler = vi.fn(async () => new Response('ok'))
    const route = withRoute({ actor: { allow: ['admin'] }, operation: 'test.admin' }, handler)

    const res = await route(request())
    const body = await res.json()

    expect(res.status).toBe(503)
    expect(body).toMatchObject({ success: false, code: 'SERVICE_UNAVAILABLE' })
    expect(JSON.stringify(body)).not.toContain('database unavailable')
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('console layout', () => {
  const render = async () => {
    const { default: Layout } = await import('@/app/admin/(console)/layout')
    return Layout({ children: null })
  }

  it('renders the shell for an admin', async () => {
    await expect(render()).resolves.toBeTruthy()
  })

  it('redirects a non-admin to access denied', async () => {
    db.user = { data: { is_admin: false }, error: null }
    await expect(render()).rejects.toThrow('redirect:/admin/access-denied')
  })

  it('raises an error the boundary can retry when the flag cannot be read', async () => {
    db.user = { data: null, error: { code: '57P03', message: 'database unavailable' } }
    await expect(render()).rejects.toThrow('Administrator access could not be checked')
  })
})

describe('logAdminAction', () => {
  it.each([
    ['logAdminAction', logAdminAction],
    ['logAdminActionStrict', logAdminActionStrict],
  ])('%s returns false and records an incident when the insert is refused', async (_name, write) => {
    db.auditError = { code: '42501', message: 'permission denied' }

    await expect(write('usr-1', 'owner@example.com', 'user_deleted', 'user', 'usr-2')).resolves.toBe(false)

    expect(logFailure).toHaveBeenCalledWith(expect.objectContaining({ operation: 'admin.audit.write' }))
  })

  it('returns true once the row is stored', async () => {
    await expect(logAdminAction('usr-1', 'owner@example.com', 'user_deleted', 'user', 'usr-2')).resolves.toBe(true)
    expect(db.auditRows).toHaveLength(1)
    expect(logFailure).not.toHaveBeenCalled()
  })
})
