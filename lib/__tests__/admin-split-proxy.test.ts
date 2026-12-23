import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Admin split: proxy.ts guards /admin/* on the admin host. Guests go to /admin/login,
 * signed-in non-admins to /admin/access-denied, `/` goes to /admin, and cookie-bearing
 * cross-origin writes to the API are refused.
 */

const getClaims = vi.fn()
const refreshSession = vi.fn()
const maybeSingle = vi.fn()

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getClaims, refreshSession },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  }),
}))

async function run(path: string, init: { cookie?: string; method?: string; headers?: Record<string, string> } = {}) {
  const { NextRequest } = await import('next/server')
  const { proxy } = await import('../../proxy')
  const headers: Record<string, string> = { ...(init.headers || {}) }
  if (init.cookie) headers.cookie = init.cookie
  const req = new NextRequest(`https://admin.example.com${path}`, { method: init.method || 'GET', headers })
  return proxy(req)
}

const location = (res: Response) => res.headers.get('Location')
const cookiesOf = (res: Response) => (res as unknown as { cookies: { get: (n: string) => { value: string } | undefined } }).cookies

describe('admin proxy', () => {
  beforeEach(() => {
    getClaims.mockReset()
    refreshSession.mockReset()
    maybeSingle.mockReset()
  })

  it('redirects / to /admin', async () => {
    const res = await run('/')
    expect(res.status).toBe(307)
    expect(location(res)).toBe('https://admin.example.com/admin')
  })

  it('redirects a guest on /admin/* to /admin/login', async () => {
    const res = await run('/admin/users')
    expect(location(res)).toBe('https://admin.example.com/admin/login')
  })

  it('lets a guest see /admin/login and /admin/access-denied', async () => {
    expect((await run('/admin/login')).status).toBe(200)
    expect((await run('/admin/access-denied')).status).toBe(200)
  })

  it('redirects a signed-in non-admin to /admin/access-denied', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'usr-1', app_metadata: {} } }, error: null })
    maybeSingle.mockResolvedValue({ data: { is_admin: false }, error: null })
    const res = await run('/admin/users', { cookie: 'sb-access-token=tok' })
    expect(location(res)).toBe('https://admin.example.com/admin/access-denied')
  })

  it('sends a signed-in non-admin on the login page to access denied', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'usr-1', app_metadata: {} } }, error: null })
    maybeSingle.mockResolvedValue({ data: null, error: null })
    const res = await run('/admin/login', { cookie: 'sb-access-token=tok' })
    expect(location(res)).toBe('https://admin.example.com/admin/access-denied')
  })

  // SEC-7: a failed read used to send the owner to "access denied".
  it('shows the retry page, not access denied, when the admin lookup errors', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'usr-1' } }, error: null })
    maybeSingle.mockResolvedValue({ data: null, error: { code: '500', message: 'boom' } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const path of ['/admin', '/admin/login']) {
      const res = await run(path, { cookie: 'sb-access-token=tok' })
      expect(res.status, path).toBe(503)
      expect(location(res), path).toBeNull()
      expect(cookiesOf(res).get('sb-access-token'), path).toBeUndefined()
    }
  })

  it('keeps a session it just refreshed when the admin lookup then errors', async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error('expired') })
    refreshSession.mockResolvedValue({
      data: { session: { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 }, user: { id: 'usr-2' } },
      error: null,
    })
    maybeSingle.mockRejectedValue(new Error('socket hang up'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await run('/admin', { cookie: 'sb-access-token=old; sb-refresh-token=old-refresh' })
    expect(res.status).toBe(503)
    expect(cookiesOf(res).get('sb-refresh-token')?.value).toBe('new-refresh')
  })

  it('lets an admin through (users.is_admin)', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'usr-2', app_metadata: {} } }, error: null })
    maybeSingle.mockResolvedValue({ data: { is_admin: true }, error: null })
    const res = await run('/admin/users', { cookie: 'sb-access-token=tok' })
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })

  // SEC-7: the claim stays in a token after the role is removed, so it must never be enough.
  it('ignores an is_admin claim when the database says the user is not an admin', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'usr-2', app_metadata: { is_admin: true } } }, error: null })
    maybeSingle.mockResolvedValue({ data: { is_admin: false }, error: null })
    const res = await run('/admin', { cookie: 'sb-access-token=tok' })
    expect(location(res)).toBe('https://admin.example.com/admin/access-denied')
  })

  it('sends an admin away from the login page to the console', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'usr-2' } }, error: null })
    maybeSingle.mockResolvedValue({ data: { is_admin: true }, error: null })
    const res = await run('/admin/login', { cookie: 'sb-access-token=tok' })
    expect(location(res)).toBe('https://admin.example.com/admin')
  })

  it('refreshes an expired session and persists the rotated cookies', async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error('expired') })
    refreshSession.mockResolvedValue({
      data: {
        session: { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 },
        user: { id: 'usr-2' },
      },
      error: null,
    })
    maybeSingle.mockResolvedValue({ data: { is_admin: true }, error: null })
    const res = await run('/admin', { cookie: 'sb-access-token=old; sb-refresh-token=old-refresh' })
    expect(res.status).toBe(200)
    expect(cookiesOf(res).get('sb-access-token')?.value).toBe('new-access')
  })

  it('passes admin API calls through without redirecting (routes answer their own 401)', async () => {
    const res = await run('/api/admin/summary')
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
  })

  it('refuses a cookie-bearing cross-origin write to the API', async () => {
    const res = await run('/api/admin/users/usr-1', {
      method: 'POST',
      cookie: 'sb-access-token=tok',
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    })
    expect(res.status).toBe(403)
  })

  it('refuses a same-site write from the learner origin', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://admin.example.com'
    const res = await run('/api/admin/users/usr-1', {
      method: 'POST',
      cookie: 'sb-access-token=tok',
      headers: { origin: 'https://example.com', 'sec-fetch-site': 'same-site', host: 'admin.example.com' },
    })
    expect(res.status).toBe(403)
    delete process.env.NEXT_PUBLIC_SITE_URL
  })

  it('accepts a same-origin write', async () => {
    const res = await run('/api/admin/users/usr-1', {
      method: 'POST',
      cookie: 'sb-access-token=tok',
      headers: { origin: 'https://admin.example.com', 'sec-fetch-site': 'same-origin' },
    })
    expect(res.status).toBe(200)
  })

  it('lets the client error beacon through without a session and without a redirect', async () => {
    const guest = await run('/api/client-errors', { method: 'POST' })
    expect(guest.status).toBe(200)
    expect(location(guest)).toBeNull()
    expect(getClaims).not.toHaveBeenCalled()

    const signedIn = await run('/api/client-errors', {
      method: 'POST',
      cookie: 'sb-access-token=tok',
      headers: { origin: 'https://admin.example.com', 'sec-fetch-site': 'same-origin' },
    })
    expect(signedIn.status).toBe(200)
    expect(location(signedIn)).toBeNull()
  })

  it('still applies the same-origin check to the client error beacon', async () => {
    const res = await run('/api/client-errors', {
      method: 'POST',
      cookie: 'sb-access-token=tok',
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    })
    expect(res.status).toBe(403)
  })

  it('lets the security digest cron through without a session (the route checks the bearer)', async () => {
    const res = await run('/api/admin/cron/security-digest', { headers: { authorization: 'Bearer anything' } })
    expect(res.status).toBe(200)
    expect(location(res)).toBeNull()
    expect(getClaims).not.toHaveBeenCalled()
    expect(refreshSession).not.toHaveBeenCalled()
  })

  describe('expired access token during a Supabase outage (audit M5)', () => {
    const cookie = 'sb-access-token=expired; sb-refresh-token=still-valid'

    beforeEach(() => {
      getClaims.mockResolvedValue({ data: null, error: new Error('expired') })
      vi.spyOn(console, 'error').mockImplementation(() => {})
    })

    it('answers 503 and does not sign out on a network error', async () => {
      refreshSession.mockResolvedValue({
        data: { session: null, user: null },
        error: { name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' },
      })
      const res = await run('/admin/users', { cookie })
      expect(res.status).toBe(503)
      expect(location(res)).toBeNull()
    })

    it('answers 503 when the refresh call throws', async () => {
      refreshSession.mockRejectedValue(new Error('socket hang up'))
      const res = await run('/admin/users', { cookie })
      expect(res.status).toBe(503)
    })

    it('still signs out to /admin/login when the refresh token is invalid', async () => {
      refreshSession.mockResolvedValue({
        data: { session: null, user: null },
        error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' },
      })
      const res = await run('/admin/users', { cookie })
      expect(location(res)).toBe('https://admin.example.com/admin/login')
    })
  })
})
