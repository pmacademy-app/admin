/**
 * Audit fixes picked up in the admin revamp (Prodily-Audit-Report.md, 2026-11-21):
 * M15 active learners KPI, M16 audit of email automation changes, L14 test certificates in prod.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const requireAdminUser = vi.fn()
const logAdminAction = vi.fn()
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: (req: Request) => requireAdminUser(req),
  logAdminAction: (...args: unknown[]) => logAdminAction(...args),
}))

const updateSetting = vi.fn()
vi.mock('@/lib/notifications/automations/service', () => ({
  EmailAutomationsService: {
    updateSetting: (...args: unknown[]) => updateSetting(...args),
    getState: async () => ({ globalPause: true }),
  },
}))

const issueTestCertificate = vi.fn()
vi.mock('@/lib/certificates-db', () => ({
  issueTestCertificate: (...args: unknown[]) => issueTestCertificate(...args),
}))

const activeUsers = vi.hoisted(() => ({ result: null as null | { active: Set<string>; activeBefore: Set<string> } }))
vi.mock('@/lib/admin/analytics-rpc', () => ({
  fetchActiveUsers: async () => activeUsers.result,
}))

const { POST: automationsPost } = await import('../../app/api/admin/emails/automations/route')
const { POST: testCertificatePost } = await import('../../app/api/admin/dev/generate-test-certificate/route')
const { AdminConsoleService } = await import('../admin/service')

const ADMIN = { authorized: true, userId: 'admin-1', email: 'admin@prodily.app' }

function post(url: string, body: unknown) {
  return new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
}

beforeEach(() => {
  requireAdminUser.mockReset().mockResolvedValue(ADMIN)
  logAdminAction.mockReset().mockResolvedValue(undefined)
  updateSetting.mockReset().mockResolvedValue({ success: true })
  issueTestCertificate.mockReset()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('M16: email automation changes are audited', () => {
  it('records a global pause with who did it', async () => {
    const res = await automationsPost(
      post('https://admin.prodily.app/api/admin/emails/automations', { settingKey: 'global_pause', payload: { enabled: true } }),
      { params: Promise.resolve({}) } as never
    )

    expect(res.status).toBe(200)
    expect(logAdminAction).toHaveBeenCalledWith(
      'admin-1',
      'admin@prodily.app',
      'email_automation_global_pause',
      'email_automation',
      'global_pause',
      { enabled: true, limit: undefined }
    )
  })

  it('names the automation when one is toggled', async () => {
    await automationsPost(
      post('https://admin.prodily.app/api/admin/emails/automations', {
        settingKey: 'toggle',
        payload: { automationKey: 'daily_reminder', enabled: false },
      }),
      { params: Promise.resolve({}) } as never
    )

    expect(logAdminAction.mock.calls[0][4]).toBe('daily_reminder')
  })

  it('writes nothing to the audit log when the change is refused', async () => {
    updateSetting.mockResolvedValue({ success: false, error: 'limit too high' })

    const res = await automationsPost(
      post('https://admin.prodily.app/api/admin/emails/automations', { settingKey: 'daily_limit', payload: { limit: 99999 } }),
      { params: Promise.resolve({}) } as never
    )

    expect(res.status).toBe(400)
    expect(logAdminAction).not.toHaveBeenCalled()
  })
})

describe('L14: test certificates are refused on every deployment', () => {
  it.each([
    { VERCEL_ENV: 'production' },
    { VERCEL_ENV: 'preview' },
    { NODE_ENV: 'production' },
  ])('returns 404 with %j and issues nothing', async (env) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)

    const res = await testCertificatePost(
      post('https://admin.prodily.app/api/admin/dev/generate-test-certificate', { targetUserId: 'u1' }),
      { params: Promise.resolve({}) } as never
    )

    expect(res.status).toBe(404)
    expect(issueTestCertificate).not.toHaveBeenCalled()
  })
})

describe('M15: active learners counts every distinct learner', () => {
  it('uses the paged admin_active_users result, not a 5000-row sample', async () => {
    const ids = Array.from({ length: 7000 }, (_, i) => `u${i}`)
    activeUsers.result = { active: new Set(ids), activeBefore: new Set() }
    const fetchSpy = vi.spyOn(global, 'fetch').mockImplementation(async () =>
      new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json', 'content-range': '0-0/0' } })
    )

    const kpis = await AdminConsoleService.getUsersKpis()

    expect(kpis.activeLearners30d).toBe(7000)
    fetchSpy.mockRestore()
  })
})
