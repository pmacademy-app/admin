import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import {
  ERROR_SEVERITIES,
  ERROR_STATUSES,
  FINGERPRINT_PATTERN,
  setErrorGroupStatus,
} from '@/lib/admin/error-groups'
import { logAdminAction } from '@/lib/admin/guard'
import { logAdminRouteFailure } from '@/lib/admin/route-failure'
import { listFilter, pageQuery } from '@/lib/admin/route-params'
import { SystemService } from '@/lib/admin/system-service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import type { AdminErrorStatusChangeResponse } from '@/lib/api/contracts/admin'

export const runtime = 'nodejs'

const listSchema = z.object({
  severity: listFilter(z.enum(ERROR_SEVERITIES)),
  category: listFilter(z.string().max(60)),
  status: listFilter(z.enum([...ERROR_STATUSES, 'open'])),
  app: listFilter(z.enum(['web', 'admin'])),
  release: listFilter(z.string().trim().max(40)),
  q: listFilter(z.string().trim().max(100)),
  showIgnored: z.enum(['true', 'false']).default('false'),
  ...pageQuery,
})

/**
 * Grouped operational errors from `system_errors` (spec §46 / §7.5).
 *
 * Filters: severity, category, status, app (web | admin), release, q, showIgnored
 * (`true` to include groups on the monitoring ignore list), page, pageSize.
 * Occurrences are SUM(occurrence_count) and last seen is MAX(updated_at).
 */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.system.errors.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/system/errors',
    query: listSchema,
  },
  async ({ query, actor, requestId }) => {
    try {
      const result = await SystemService.getErrorGroups({ ...query, showIgnored: query.showIgnored === 'true' })
      return NextResponse.json({ success: true, ...result })
    } catch (error) {
      await logAdminRouteFailure({
        operation: 'admin.system.errors.get',
        summary: 'System errors could not be listed',
        error,
        requestId,
        userId: requireAdmin(actor).userId,
      })
      throw new RouteError(500, 'ERRORS_QUERY_FAILED', 'Errors could not be loaded. Try again in a minute.')
    }
  }
)

const changeSchema = z
  .object({
    fingerprint: z.string().regex(FINGERPRINT_PATTERN, 'That error id is not valid.'),
    newStatus: z.enum(ERROR_STATUSES, { error: 'Status must be new, acknowledged or resolved.' }),
  })
  .strict()

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.system.errors.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/system/errors',
    body: changeSchema,
  },
  async ({ body, actor, requestId }) => {
    const admin = requireAdmin(actor)
    const { fingerprint, newStatus } = body

    const result = await setErrorGroupStatus({ fingerprints: [fingerprint] }, newStatus).catch(async (error: unknown) => {
      await logAdminRouteFailure({
        operation: 'admin.system.errors.patch',
        summary: 'System error status could not be updated',
        error,
        requestId,
        userId: admin.userId,
      })
      throw new RouteError(500, 'ERROR_UPDATE_FAILED', 'The error could not be updated. Try again in a minute.')
    })

    if (result.matchedGroups === 0) {
      throw new RouteError(404, 'NOT_FOUND', 'That error no longer exists. Refresh the list.')
    }
    if (result.changedRows > 0) {
      await logAdminAction(admin.userId, admin.email, `system_error_${newStatus}`, 'system_error', fingerprint, {
        newStatus,
        changedRows: result.changedRows,
      })
      revalidateAdminShell()
    }
    return NextResponse.json({ success: true, status: newStatus, ...result } satisfies AdminErrorStatusChangeResponse)
  }
)
