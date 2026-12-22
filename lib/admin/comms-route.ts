/** Shared pieces of the routes that send something to learners, or can start a send. */
import { z } from 'zod'
import { RouteError, type RateLimitRule } from '@/lib/api/with-route'
import { logAdminActionStrict } from './guard'

/**
 * The limit for a route that can cause a send. It refuses when the limiter itself is down.
 * Never put it on pause or cancel, which must always work.
 */
export function sendLimit(name: string, limit = 10): RateLimitRule[] {
  return [
    {
      key: ({ actor }) => (actor.kind === 'admin' ? `admin_${name}_${actor.userId}` : null),
      limit,
      windowMs: 60_000,
      failClosed: true,
    },
  ]
}

/** What the admin had on screen when they confirmed. Left out by a client that does not know. */
export const seenVersions = {
  expectedUpdatedAt: z.iso.datetime({ offset: true }).optional(),
  expectedTemplateUpdatedAt: z.iso.datetime({ offset: true }).nullish(),
}

/** Called by a service after its last check and before its first write. Throws to stop the action. */
export type RecordAudit = (details: Record<string, unknown>) => Promise<void>

export function auditFirst(
  admin: { userId: string; email?: string | null },
  action: string,
  targetType: string,
  targetId?: string
): RecordAudit {
  return async (details) => {
    if (await logAdminActionStrict(admin.userId, admin.email || '', action, targetType, targetId, details)) return
    throw new RouteError(
      503,
      'AUDIT_FAILED',
      'This was not done, because it could not be recorded in the audit log. Try again in a minute.'
    )
  }
}
