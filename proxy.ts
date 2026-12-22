import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { REQUEST_ID_HEADER, resolveRequestId } from '@/lib/monitoring/request-id'
import { setSessionCookies } from '@/lib/auth/session-cookies'
import { isDefiniteRefreshFailure } from '@/lib/auth/refresh-failure'
import { isAllowedApiOrigin } from '@/lib/security/origin-check'
import { lookupAdminStatus, type AdminStatus } from '@/lib/admin/authorization'

/**
 * Admin console proxy (Next 16 `proxy.ts`, formerly middleware).
 *
 * A trimmed version of the web repo's proxy with no learner gates (no maintenance mode,
 * onboarding, consent, referral or lesson redirects). It does four things:
 *   1. same-origin check for cookie-bearing non-GET API calls (SEC-12),
 *   2. session refresh: verifies the access token, falls back to the refresh token and
 *      persists a rotated pair on the response,
 *   3. /admin/* guard: guests go to /admin/login, signed-in non-admins to /admin/access-denied,
 *      and a session or admin flag that could not be checked gets a 503 page that retries,
 *   4. `/` goes to /admin.
 * Static security headers (CSP and friends) come from next.config.ts.
 */

const ADMIN_HOME = '/admin'
const ADMIN_LOGIN_PAGE = '/admin/login'
const ACCESS_DENIED_PAGE = '/admin/access-denied'
/** Vercel cron path: authenticated by the CRON_SECRET bearer in the route, never by a session. */
const SECURITY_DIGEST_CRON_PATH = '/api/admin/cron/security-digest'

type Session = { access_token: string; refresh_token: string; expires_in?: number }

interface ProxyUser {
  id: string
}

function passThrough(request: NextRequest, requestId: string): NextResponse {
  const headers = new Headers(request.headers)
  headers.set(REQUEST_ID_HEADER, requestId)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set(REQUEST_ID_HEADER, requestId)
  return response
}

function withSession(response: NextResponse, session: Session | null): NextResponse {
  return session ? setSessionCookies(response, session) : response
}

export async function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request)
  const response = await routeRequest(request, requestId)
  if (!response.headers.has(REQUEST_ID_HEADER)) {
    response.headers.set(REQUEST_ID_HEADER, requestId)
  }
  return response
}

async function resolveUser(
  request: NextRequest,
  supabaseUrl: string,
  supabaseAnonKey: string
): Promise<{
  user: ProxyUser | null
  session: Session | null
  accessToken: string | null
  /** The refresh could not be decided (network error, auth 5xx); keep the cookies. */
  refreshUnavailable?: boolean
}> {
  const accessToken = request.cookies.get('sb-access-token')?.value ?? null
  const refreshToken = request.cookies.get('sb-refresh-token')?.value ?? null
  if (!accessToken && !refreshToken) return { user: null, session: null, accessToken: null }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false } })

  if (accessToken) {
    try {
      const { data, error } = await supabase.auth.getClaims(accessToken)
      const claims = data?.claims
      if (!error && claims?.sub && typeof claims.sub === 'string') {
        return {
          user: { id: claims.sub },
          session: null,
          accessToken,
        }
      }
    } catch (err) {
      console.error('[proxy] auth verification error:', err)
    }
  }

  if (refreshToken) {
    try {
      const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken })
      if (!error && data?.session && data?.user) {
        return {
          user: { id: data.user.id },
          session: data.session,
          accessToken: data.session.access_token,
        }
      }
      // A network error or auth-server 5xx: the refresh token may still be valid.
      if (error && !isDefiniteRefreshFailure(error)) {
        return { user: null, session: null, accessToken: null, refreshUnavailable: true }
      }
    } catch (err) {
      console.error('[proxy] refresh session error:', err)
      return { user: null, session: null, accessToken: null, refreshUnavailable: true }
    }
  }
  return { user: null, session: null, accessToken: null }
}

/**
 * Admin status from the `users.is_admin` row, read with the user's own token (RLS lets a user
 * read their own row). The row is the only source: a token claim outlives a revoked admin role.
 */
async function resolveAdminStatus(
  user: ProxyUser,
  accessToken: string | null,
  supabaseUrl: string,
  supabaseAnonKey: string
): Promise<AdminStatus> {
  if (!accessToken) return 'not_admin'
  const client = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false },
  })
  return lookupAdminStatus(client, user.id)
}

/** Shown when the session or the admin flag could not be checked. Keeps the cookies and retries. */
function retryPage(): NextResponse {
  return new NextResponse(
    '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Reconnecting</title><p style="font-family:system-ui,sans-serif;padding:2rem">We could not reach the sign-in service. Retrying in a few seconds…</p>',
    { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '5', 'cache-control': 'no-store' } }
  )
}

async function routeRequest(request: NextRequest, requestId: string): Promise<NextResponse> {
  const path = request.nextUrl.pathname
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mock.supabase.co'
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'mock-anon-key'

  const isApiRoute = path.startsWith('/api/')
  if (isApiRoute && !isAllowedApiOrigin(request, path)) {
    return NextResponse.json(
      { success: false, error: 'Cross-origin request forbidden.', code: 'FORBIDDEN', requestId },
      { status: 403, headers: { [REQUEST_ID_HEADER]: requestId } }
    )
  }

  if (path === '/') {
    return NextResponse.redirect(new URL(ADMIN_HOME, request.url))
  }

  // /api/auth/* manages the session itself.
  if (path.startsWith('/api/auth/')) return passThrough(request, requestId)

  // The client error beacon must reach its route without a session: a crashed page
  // (the login page, an expired session) still reports. The same-origin check above
  // still applies; the route rate limits and attributes the report itself.
  if (path === '/api/client-errors') return passThrough(request, requestId)

  // The security digest cron carries no session: Vercel calls it with
  // `Authorization: Bearer ${CRON_SECRET}`, and the route's cron actor refuses any
  // request without that secret (401). No session is read or refreshed for it.
  if (path === SECURITY_DIGEST_CRON_PATH) return passThrough(request, requestId)

  const isAdminApi = path.startsWith('/api/admin/')
  const isAdminArea = path === ADMIN_HOME || path.startsWith(`${ADMIN_HOME}/`)
  if (!isAdminApi && !isAdminArea) return passThrough(request, requestId)

  if (path === ACCESS_DENIED_PAGE) return passThrough(request, requestId)

  const { user, session, accessToken, refreshUnavailable } = await resolveUser(request, supabaseUrl, supabaseAnonKey)

  // Admin APIs authorize the caller themselves (withRoute admin policy) and answer their own
  // 401/403. The proxy only persists a refreshed token pair for them.
  if (isAdminApi) return withSession(passThrough(request, requestId), session)

  if (path === ADMIN_LOGIN_PAGE) {
    if (!user) return passThrough(request, requestId)
    const status = await resolveAdminStatus(user, accessToken, supabaseUrl, supabaseAnonKey)
    if (status === 'unknown') return withSession(retryPage(), session)
    const target = status === 'admin' ? ADMIN_HOME : ACCESS_DENIED_PAGE
    return withSession(NextResponse.redirect(new URL(target, request.url)), session)
  }

  if (!user) {
    // The auth server could not be reached: signing the admin out over that would be wrong.
    if (refreshUnavailable) return retryPage()
    const response = NextResponse.redirect(new URL(ADMIN_LOGIN_PAGE, request.url))
    response.cookies.delete('sb-access-token')
    response.cookies.delete('sb-refresh-token')
    return response
  }

  const status = await resolveAdminStatus(user, accessToken, supabaseUrl, supabaseAnonKey)
  if (status === 'unknown') return withSession(retryPage(), session)
  if (status !== 'admin') {
    return withSession(NextResponse.redirect(new URL(ACCESS_DENIED_PAGE, request.url)), session)
  }

  return withSession(passThrough(request, requestId), session)
}

export const config = {
  matcher: [
    // Everything except static assets and files with an extension (robots.txt, favicon.ico).
    '/((?!_next/static|_next/image|brand/|[^/]*\\.[^/]*$).*)',
  ],
}
