import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * SEC-6: "revoked" is only reported when the provider said the session is over. Signing out
 * still clears the cookies on this browser whatever the provider answers.
 */

const refreshSession = vi.fn()
const signOut = vi.fn()

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { refreshSession, signOut } }) }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => ({ auth: { admin: { signOut } } }) }))

const session = { access_token: 'access-1', refresh_token: 'refresh-2' }

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://mock.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon')
  refreshSession.mockReset().mockResolvedValue({ data: { session }, error: null })
  signOut.mockReset().mockResolvedValue({ error: null })
})

const post = async (path: 'session' | 'logout') => {
  const { POST } =
    path === 'session' ? await import('@/app/api/auth/session/route') : await import('@/app/api/auth/logout/route')
  const res = await POST(
    new NextRequest(`http://localhost:3000/api/auth/${path}`, {
      method: 'POST',
      headers: { cookie: 'sb-access-token=access-1; sb-refresh-token=refresh-1' },
    }),
    { params: Promise.resolve({}) }
  )
  const cookies = (res as unknown as { cookies: { get: (n: string) => { value: string } | undefined } }).cookies
  return { body: await res.json(), cookies }
}

describe.each(['session', 'logout'] as const)('POST /api/auth/%s', (path) => {
  it('reports revoked when the provider ended the session', async () => {
    const { body } = await post(path)
    expect(body.revocation).toBe('revoked')
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('reports revoked when the provider already rejects the refresh token', async () => {
    refreshSession.mockResolvedValue({ data: { session: null }, error: { name: 'AuthApiError', status: 400 } })
    expect((await post(path)).body.revocation).toBe('revoked')
  })

  it.each([
    ['the network is down', { name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' }],
    ['the provider answers 5xx', { name: 'AuthApiError', status: 503, message: 'unavailable' }],
  ])('reports failed but still clears the cookies when %s', async (_case, error) => {
    refreshSession.mockResolvedValue({ data: { session: null }, error })

    const { body, cookies } = await post(path)

    expect(body.revocation).toBe('failed')
    for (const name of ['sb-access-token', 'sb-refresh-token']) {
      expect(cookies.get(name)?.value, name).toBe('')
    }
  })

  it('reports failed when the sign-out call itself is refused', async () => {
    signOut.mockResolvedValue({ error: { status: 500, message: 'boom' } })
    expect((await post(path)).body.revocation).toBe('failed')
  })
})
