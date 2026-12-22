import { createServiceRoleClient } from '../supabase'
import { getAuthenticatedUserFromRequest } from '../auth'
import { logAdminRouteFailure } from './route-failure'

export interface AdminAuthResult {
  authorized: boolean
  userId?: string
  email?: string
  error?: string
  statusCode?: number
}

export interface RequireAdminOptions {
  silent?: boolean
}

interface CachedAdminAuth {
  result: AdminAuthResult
  loggedAudit: boolean
  userId?: string
  userEmail?: string
}

/** PostgREST's code for `.single()` finding no row: the query worked, the account does not exist. */
const NO_ROW_CODE = 'PGRST116'

const adminGuardCache = new WeakMap<Request, CachedAdminAuth>()

/**
 * Internal resolver for server-side authorization guard verifying admin status.
 */
async function resolveRequireAdminUser(
  request: Request,
  options?: RequireAdminOptions
): Promise<CachedAdminAuth> {
  const authUser = await getAuthenticatedUserFromRequest(request)
  if (!authUser) {
    return {
      result: {
        authorized: false,
        error: 'Authentication required',
        statusCode: 401,
      },
      loggedAudit: false,
    }
  }

  const supabase = createServiceRoleClient()
  const { data: userRow, error } = await supabase
    .from('users')
    .select('is_admin, email')
    .eq('id', authUser.id)
    .single()

  const typedUserRow = userRow as unknown as { is_admin?: boolean; email: string } | null

  // Refused, but not as a denial: nothing is known about this account yet.
  if (error && error.code !== NO_ROW_CODE) {
    console.error('[admin] is_admin lookup failed:', { userId: authUser.id, code: error.code })
    return {
      result: {
        authorized: false,
        error: 'Your access could not be checked. Try again in a minute.',
        statusCode: 503,
      },
      loggedAudit: true,
      userId: authUser.id,
      userEmail: authUser.email || 'unknown',
    }
  }

  if (!typedUserRow) {
    if (!options?.silent) {
      await logAdminAction(authUser.id, authUser.email || 'unknown', 'access_denied', 'system', undefined, { reason: 'User record missing' })
    }
    return {
      result: {
        authorized: false,
        error: 'User account record not found',
        statusCode: 403,
      },
      loggedAudit: !options?.silent,
      userId: authUser.id,
      userEmail: authUser.email || 'unknown',
    }
  }

  // Admin authorization comes only from the database flag users.is_admin. No email address,
  // from the auth session or from `users.email`, ever grants admin access. The flag is
  // protected from self-promotion by the guard_privileged_user_columns trigger.
  const isAuthorizedAdmin = typedUserRow.is_admin === true

  if (!isAuthorizedAdmin) {
    if (!options?.silent) {
      await logAdminAction(authUser.id, typedUserRow.email, 'access_denied', 'system', undefined, { reason: 'Non-admin user' })
    }
    return {
      result: {
        authorized: false,
        error: 'Access denied: Admin privileges required',
        statusCode: 403,
      },
      loggedAudit: !options?.silent,
      userId: authUser.id,
      userEmail: typedUserRow.email,
    }
  }

  const trustedEmail = authUser.email || typedUserRow.email

  return {
    result: {
      authorized: true,
      userId: authUser.id,
      email: trustedEmail,
    },
    loggedAudit: false,
    userId: authUser.id,
    userEmail: trustedEmail,
  }
}

/**
 * Server-side authorization guard verifying whether the requesting user is an admin.
 * Deduplicated per request instance using WeakMap.
 */
export async function requireAdminUser(
  request: Request,
  options?: RequireAdminOptions
): Promise<AdminAuthResult> {
  const cached = adminGuardCache.get(request)
  if (cached) {
    // If this call explicitly wants auditing and the cached denial was silent, emit the audit log now
    if (!options?.silent && !cached.result.authorized && !cached.loggedAudit && cached.userId) {
      cached.loggedAudit = true
      await logAdminAction(
        cached.userId,
        cached.userEmail || 'unknown',
        'access_denied',
        'system',
        undefined,
        { reason: 'Non-admin user' }
      )
    }
    return cached.result
  }

  const cachedAuth = await resolveRequireAdminUser(request, options)
  adminGuardCache.set(request, cachedAuth)
  return cachedAuth.result
}

/**
 * Writes one `admin_audit_logs` row and says whether it was stored. Never throws, so an
 * action that has already happened can still be reported as done; a lost row is recorded
 * as an incident because nobody would notice it otherwise.
 */
export async function logAdminAction(
  adminId: string,
  adminEmail: string,
  action: string,
  targetType: string,
  targetId?: string,
  details?: Record<string, unknown>
): Promise<boolean> {
  try {
    const supabase = createServiceRoleClient()
    const { error } = await (supabase.from('admin_audit_logs') as unknown as {
      insert: (row: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>
    }).insert({
      admin_user_id: adminId,
      admin_email: adminEmail,
      action,
      target_resource: targetType,
      target_id: targetId || null,
      metadata: details || {},
    })
    if (!error) return true
    await reportLostAuditRow(action, adminId, error.message ?? 'insert failed')
  } catch (error) {
    await reportLostAuditRow(action, adminId, error)
  }
  return false
}

async function reportLostAuditRow(action: string, adminId: string, error: unknown): Promise<void> {
  console.error(`[AdminAuditLog] Audit row not saved for ${action}:`, error)
  await logAdminRouteFailure({
    operation: 'admin.audit.write',
    summary: 'An admin action was not written to the audit log',
    error,
    userId: adminId,
  })
}

/**
 * Audit write for actions that must not happen unrecorded: deleting, sending, granting a
 * privilege. Call it before the action (or undo the action) and stop when it returns false.
 * Never use it for cancel, pause, switch off or resolve, which must work while the audit
 * table is unreachable.
 */
export async function logAdminActionStrict(...args: Parameters<typeof logAdminAction>): Promise<boolean> {
  return logAdminAction(...args)
}
