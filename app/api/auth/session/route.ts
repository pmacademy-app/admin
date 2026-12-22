import { NextResponse } from 'next/server'

import { withRoute } from '@/lib/api/with-route'
import { getAuthenticatedUserFromRequest } from '@/lib/auth'
import { revokeSession } from '@/lib/auth/revoke-session'
import { clearSessionCookies, REFRESH_TOKEN_COOKIE } from '@/lib/auth/session-cookies'

/**
 * GET /api/auth/session
 *
 * Anonymous by policy: reporting "you are not signed in" is the useful answer for
 * an unauthenticated caller, so this must never 401. It resolves the user itself
 * and always returns 200.
 */
export const GET = withRoute(
  {
    actor: { allow: ['anonymous'] },
    operation: 'auth.session.read',
    domain: 'auth',
    summary: 'Unhandled exception reading the auth session',
  },
  async ({ request }) => {
    try {
      const user = await getAuthenticatedUserFromRequest(request)
      if (!user) {
        return NextResponse.json({ authenticated: false, user: null }, { status: 200 })
      }
      return NextResponse.json(
        {
          authenticated: true,
          user: {
            id: user.id,
            email: user.email,
            full_name: (user.user_metadata?.full_name as string) || (user.user_metadata?.name as string) || null,
          },
        },
        { status: 200 }
      )
    } catch {
      return NextResponse.json({ authenticated: false, user: null }, { status: 200 })
    }
  }
)

/**
 * POST /api/auth/session
 *
 * Sign-out only (B13-A).
 *
 * This route used to be the client session bridge: the browser held a Supabase session
 * in localStorage, `AuthStateListener` watched it, and every sign-in or token refresh
 * POSTed the session here so the server could mirror it into httpOnly cookies. That is
 * the architecture F-02 describes, and the ingest half of it is now gone along with the
 * listener. The server issues the cookies at login; nothing hands it a session anymore.
 *
 * Accepting a session from the browser at all was the part worth removing. Even with
 * verification against Supabase it meant the session model had two writers, and a token
 * had to exist in JavaScript for the caller to send one. Now there is one writer.
 *
 * What remains is sign-out, and it does more than it used to. It revokes the refresh
 * token at the provider *before* clearing the cookies, rather than leaving that to a
 * browser `signOut()` call. With no persisted browser session there is no local session
 * for the client to revoke, so if the server did not do it the refresh token would stay
 * valid at Supabase for its full thirty days after the user had visibly logged out.
 *
 * Revocation failure does not fail the request. Clearing the cookies is the part the
 * user can observe and the part that ends the session for this browser; refusing to
 * clear them because the provider was unreachable would leave someone logged in at a
 * shared machine because of a network blip. The failure is logged and reported in the
 * body so a caller can surface it.
 *
 * Anonymous by policy: signing out must work even when the access token has already
 * expired, which is exactly when a learner is most likely to be clicking it.
 */

export const POST = withRoute(
  {
    actor: { allow: ['anonymous'] },
    operation: 'auth.session.sign_out',
    domain: 'auth',
    summary: 'Unhandled exception signing out',
  },
  async ({ request }) => {
    const revocation = await revokeSession({
      refreshToken: request.cookies.get(REFRESH_TOKEN_COOKIE)?.value ?? null,
    })

    const response = NextResponse.json(
      { message: 'Signed out successfully.', revocation },
      { status: 200 }
    )
    clearSessionCookies(response)
    return response
  }
)
