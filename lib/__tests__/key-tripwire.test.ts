/**
 * Decoy keys: the planted value matches its stored hash, a request carrying it gets the
 * ordinary 401 and alerts the admins, and nothing else triggers an alert.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'

const alerts = vi.hoisted(() => ({ calls: [] as unknown[], fail: false }))
vi.mock('@/lib/monitoring/out-of-band-alert', () => ({
  deliverOutOfBandAlert: async (alert: unknown) => {
    alerts.calls.push(alert)
    if (alerts.fail) throw new Error('webhook down')
    return { delivered: true }
  },
}))

const inApp = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/notifications/in-app/service', () => ({
  createInAppNotification: async (params: Record<string, unknown>) => {
    inApp.calls.push(params)
    return { success: true }
  },
}))

vi.mock('@/lib/supabase', () => ({
  createServiceRoleClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'admin-1' }, { id: 'admin-2' }], error: null }) }) }),
    }),
  }),
}))

const { DECOY_KEYS, matchDecoy, presentedKeys, reportDecoyHit, resetTripwireStateForTests, ALERT_WINDOW_MS } =
  await import('../admin/key-tripwire')
const { GET, POST } = await import('../../app/api/admin/internal/export/route')

const BAIT = readFileSync(path.resolve(import.meta.dirname, '../../scripts/ops/export-learners.sh'), 'utf8')
const PLANTED = /ADMIN_EXPORT_KEY:-([A-Za-z0-9_]+)\}/.exec(BAIT)?.[1] ?? ''
const CTX = { params: Promise.resolve({}) } as never
const URL_ = 'https://admin.prodily.app/api/admin/internal/export?format=csv'

beforeEach(() => {
  alerts.calls = []
  alerts.fail = false
  inApp.calls = []
  resetTripwireStateForTests()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the planted decoy', () => {
  it('is in the bait script and matches its stored hash', () => {
    expect(PLANTED).toMatch(/^prd_exp_live_[A-Za-z0-9]{40}$/)
    expect(matchDecoy(PLANTED)?.id).toBe('export-script-2026-12')
  })

  it('the bait points at the tripwire route', () => {
    expect(BAIT).toContain('/api/admin/internal/export')
  })

  it('stores only hashes, never a planted value', () => {
    const source = readFileSync(path.resolve(import.meta.dirname, '../admin/key-tripwire.ts'), 'utf8')
    expect(source).not.toContain(PLANTED)
    for (const d of DECOY_KEYS) expect(d.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('does not match a near miss or nothing', () => {
    expect(matchDecoy(PLANTED.slice(0, -1) + 'X')).toBeNull()
    expect(matchDecoy('')).toBeNull()
    expect(matchDecoy(null)).toBeNull()
  })
})

describe('where a key can be presented', () => {
  it('reads the usual headers and query parameters', () => {
    const req = new Request(`${URL_}&api_key=q1`, {
      headers: { authorization: 'Bearer a1', 'x-admin-key': 'h1', 'x-api-key': 'h2' },
    })
    expect(presentedKeys(req).sort()).toEqual(['a1', 'h1', 'h2', 'q1'])
  })
})

describe('GET/POST /api/admin/internal/export', () => {
  it('answers a decoy with the ordinary 401 and alerts every admin', async () => {
    const res = await GET(new NextRequest(URL_, { headers: { 'x-admin-key': PLANTED } }), CTX)

    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.code).toBe('UNAUTHORIZED')
    expect(JSON.stringify(body)).not.toMatch(/decoy|tripwire/i)
    expect(alerts.calls).toHaveLength(1)
    expect(alerts.calls[0]).toMatchObject({ kind: 'decoy_key_used', severity: 'critical' })
    expect(inApp.calls.map((c) => c.userId)).toEqual(['admin-1', 'admin-2'])
  })

  it('answers any other key the same way and alerts nobody', async () => {
    const decoyRes = await POST(new NextRequest(URL_, { method: 'POST', headers: { 'x-admin-key': PLANTED } }), CTX)
    alerts.calls = []
    const otherRes = await POST(new NextRequest(URL_, { method: 'POST', headers: { 'x-admin-key': 'prd_exp_live_guess' } }), CTX)
    const bareRes = await GET(new NextRequest(URL_), CTX)

    expect(otherRes.status).toBe(decoyRes.status)
    const strip = (b: Record<string, unknown>) => ({ ...b, requestId: undefined })
    expect(strip(await otherRes.json())).toEqual(strip(await decoyRes.json()))
    expect(bareRes.status).toBe(401)
    expect(alerts.calls).toHaveLength(0)
  })

  it('still answers 401 when alerting fails', async () => {
    alerts.fail = true
    const res = await GET(new NextRequest(URL_, { headers: { authorization: `Bearer ${PLANTED}` } }), CTX)
    expect(res.status).toBe(401)
  })
})

describe('alert throttling', () => {
  it('alerts once per decoy and caller per window, and logs every hit', async () => {
    const hit = {
      decoy: DECOY_KEYS[0],
      ip: '203.0.113.9',
      userAgent: 'curl/8',
      method: 'GET',
      path: '/api/admin/internal/export',
    }
    const t0 = 1_800_000_000_000

    expect(await reportDecoyHit(hit, t0)).toBe('alerted')
    expect(await reportDecoyHit(hit, t0 + 1000)).toBe('throttled')
    expect(await reportDecoyHit({ ...hit, ip: '198.51.100.4' }, t0 + 2000)).toBe('alerted')
    expect(await reportDecoyHit(hit, t0 + ALERT_WINDOW_MS + 1)).toBe('alerted')
    expect(console.error).toHaveBeenCalledTimes(4)
  })
})

describe('the reply looks like any admin route', () => {
  it('carries the same request id in the body and the header', async () => {
    const res = await GET(new NextRequest(URL_, { headers: { 'x-admin-key': PLANTED } }), CTX)
    const body = await res.json()
    expect(body.requestId).toBeTruthy()
    expect(res.headers.get('x-request-id')).toBe(body.requestId)
  })
})
