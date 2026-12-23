import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import {
  ERROR_SEVERITIES,
  ERROR_STATUSES,
  FINGERPRINT_PATTERN,
  listErrorGroups,
  setErrorGroupStatus,
} from '@/lib/admin/error-groups'
import { logAdminAction } from '@/lib/admin/guard'
import { logAdminRouteFailure } from '@/lib/admin/route-failure'
import { listFilter, pageQuery, uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import type { AdminErrorStatusChangeResponse } from '@/lib/api/contracts/admin'

export const runtime = 'nodejs'

const daysSchema = z.number().int().min(1).max(3650)
const DAY_LIST_ERROR = 'Give up to 10 numbers of days to count for, like 7,30.'

const listSchema = z.object({
  // `new` when the caller does not say, `all` for no status filter.
  status: z.enum([...ERROR_STATUSES, 'open', 'all']).default('new'),
  severity: listFilter(z.enum(ERROR_SEVERITIES)),
  category: listFilter(z.string().max(60)),
  app: listFilter(z.enum(['web', 'admin'])),
  q: listFilter(z.string().trim().max(100)),
  showIgnored: z.enum(['true', 'false']).default('false'),
  needsAttention: z.enum(['true', 'false']).default('false'),
  countOlderThanDays: z
    .string()
    .transform((list) => list.split(',').map(Number))
    .refine((days) => z.array(daysSchema).max(10).safeParse(days).success, DAY_LIST_ERROR)
    .optional(),
  ...pageQuery,
})

/**
 * GET /api/admin/system/alerts
 *
 * Error groups (one per fingerprint), most recently seen first, plus counts of everything
 * that is open. `summary.needsAttention` is the number the sidebar badge shows, and
 * `needsAttention=true` lists those groups. `countOlderThanDays=7,30` adds `olderThan`: how
 * many open groups a PATCH with each of those `olderThanDays` would resolve.
 */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.system.alerts.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/system/alerts',
    query: listSchema,
  },
  async ({ query, actor, requestId }) => {
    const { status, showIgnored, needsAttention, ...filters } = query
    try {
      const result = await listErrorGroups({
        ...filters,
        status: status === 'all' ? undefined : status,
        showIgnored: showIgnored === 'true',
        needsAttention: needsAttention === 'true',
      })
      return NextResponse.json({ success: true, ...result })
    } catch (error) {
      // Never an empty success: that would show a broken read as "no alerts".
      await logAdminRouteFailure({
        operation: 'admin.alerts_query',
        summary: 'System alerts could not be read from the database',
        error,
        requestId,
        userId: requireAdmin(actor).userId,
      })
      throw new RouteError(500, 'ALERTS_QUERY_FAILED', 'Alerts could not be loaded. Try again in a minute.')
    }
  }
)

const changeSchema = z.union(
  [
    z
      .object({
        fingerprints: z.array(z.string().regex(FINGERPRINT_PATTERN)).min(1).max(100),
        status: z.enum(ERROR_STATUSES),
      })
      .strict(),
    z.object({ id: uuidSchema, status: z.enum(ERROR_STATUSES) }).strict(),
    z.object({ olderThanDays: daysSchema, status: z.literal('resolved') }).strict(),
  ],
  { error: 'Choose 1 to 100 alerts, or a number of days, and the status to set.' }
)

/**
 * PATCH /api/admin/system/alerts
 *
 * Sets the status of whole groups: the ones named, the one a row id belongs to, or every
 * open group not seen for `olderThanDays` days. The audit row is written afterwards and
 * cannot stop the change, so alerts can be closed while the audit table is unreachable.
 */
export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.system.alerts.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/system/alerts',
    body: changeSchema,
  },
  async ({ body, actor, requestId }) => {
    const admin = requireAdmin(actor)
    const { status, ...target } = body

    const result = await setErrorGroupStatus(target, status).catch(async (error: unknown) => {
      await logAdminRouteFailure({
        operation: 'admin.system.alerts.patch',
        summary: 'System alert status could not be updated',
        error,
        requestId,
        userId: admin.userId,
      })
      throw new RouteError(500, 'ALERT_UPDATE_FAILED', 'Not every alert could be updated. Refresh the list and try again.')
    })

    if (result.matchedGroups === 0 && !('olderThanDays' in target)) {
      throw new RouteError(404, 'NOT_FOUND', 'That alert no longer exists. Refresh the list.')
    }
    if (result.changedRows > 0) {
      const named = 'fingerprints' in target ? target.fingerprints : []
      await logAdminAction(
        admin.userId,
        admin.email,
        `system_alert_${status}`,
        'system_error',
        'id' in target ? target.id : named.length === 1 ? named[0] : undefined,
        { ...target, status, changedGroups: result.changedGroups, changedRows: result.changedRows }
      )
      revalidateAdminShell()
    }
    return NextResponse.json({ success: true, status, ...result } satisfies AdminErrorStatusChangeResponse)
  }
)
