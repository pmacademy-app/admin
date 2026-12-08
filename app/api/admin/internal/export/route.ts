/**
 * Tripwire. No real feature lives here: the decoy keys in lib/admin/key-tripwire.ts point
 * callers at this address. Every caller gets the same 401 the admin API gives any bad
 * credential; a request carrying a decoy key also alerts the admins.
 *
 * The actor policy is anonymous on purpose: nobody is ever let in, and no presented token is
 * verified against Supabase, so a decoy never reaches the auth server.
 */
import { withRoute } from '@/lib/api/with-route'
import { describeHit, findDecoy, reportDecoyHit } from '@/lib/admin/key-tripwire'
import { apiError } from '@/lib/errors/api-response'

export const dynamic = 'force-dynamic'

async function handle({ request, requestId }: { request: Request; requestId: string }) {
  const decoy = findDecoy(request)
  if (decoy) {
    try {
      await reportDecoyHit(describeHit(request, decoy))
    } catch {
      // The answer below must not change because alerting failed.
    }
  }
  const response = apiError({
    status: 401,
    code: 'UNAUTHORIZED',
    message: 'Authentication required.',
    requestId,
  })
  response.headers.set('cache-control', 'no-store')
  return response
}

export const GET = withRoute(
  {
    actor: { allow: ['anonymous'] },
    operation: 'admin.internal.export.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/internal/export',
  },
  handle
)

export const POST = withRoute(
  {
    actor: { allow: ['anonymous'] },
    operation: 'admin.internal.export.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/internal/export',
  },
  handle
)
