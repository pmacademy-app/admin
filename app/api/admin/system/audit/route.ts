import { NextResponse } from 'next/server'
import { z } from 'zod'

import { logAdminRouteFailure } from '@/lib/admin/route-failure'
import { pageQuery } from '@/lib/admin/route-params'
import { isValidDay } from '@/lib/admin/security-digest/time'
import { SystemService } from '@/lib/admin/system-service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

const textFilter = z.string().trim().max(100).optional()
/** A calendar day (YYYY-MM-DD, India time) or an ISO instant. The filter form sends '' when it is empty. */
const dateFilter = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z
    .string()
    .refine((value) => isValidDay(value) || z.iso.datetime({ offset: true }).safeParse(value).success, {
      error: 'Dates must be written as YYYY-MM-DD.',
    })
    .optional()
)

const auditQuerySchema = z.object({
  admin: textFilter,
  action: textFilter,
  target: textFilter,
  from: dateFilter,
  to: dateFilter,
  ...pageQuery,
})

/**
 * System Audit Log API route (`/api/admin/system/audit`).
 * Filters: admin, action (key or label), target, from, to, page, pageSize.
 */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.system.audit.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/system/audit',
    query: auditQuerySchema,
  },
  async ({ query, actor, requestId }) => {
    try {
      const result = await SystemService.getAuditLog(query)
      return NextResponse.json({ success: true, ...result })
    } catch (error) {
      await logAdminRouteFailure({
        operation: 'admin.system.audit.get',
        summary: 'Admin audit log could not be listed',
        error,
        requestId,
        userId: requireAdmin(actor).userId,
      })
      throw new RouteError(500, 'AUDIT_QUERY_FAILED', 'The audit log could not be loaded. Try again in a minute.')
    }
  }
)
