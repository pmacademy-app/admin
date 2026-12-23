import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { createInAppSchema } from '@/lib/admin/in-app-schemas'
import { logAdminRouteFailure } from '@/lib/admin/route-failure'
import { listFilter, pageQuery } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const listQuery = z.object({
  ...pageQuery,
  status: listFilter(z.enum(['draft', 'scheduled', 'sending', 'completed', 'paused', 'cancelled', 'failed'])),
  search: z.string().trim().max(200).optional(),
})

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/notifications/in-app',
    query: listQuery,
  },
  async ({ query: { page, pageSize, status, search } }) => {
    const result = await InAppManagerService.listBroadcasts(page, pageSize, status, search)
    return NextResponse.json({ success: true, ...result })
  }
)

/** Saves a draft or a scheduled notification, or saves one and sends it right away. */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/in-app',
    body: createInAppSchema,
    rateLimit: sendLimit('in_app_create'),
  },
  async ({ actor, body }) => {
    const admin = requireAdmin(actor)
    const item = await InAppManagerService.createBroadcast({ ...body, createdBy: admin.userId })
    await logAdminAction(admin.userId, admin.email || '', 'in_app_notification_created', 'in_app_broadcast', item.id, {
      title: item.title,
      audience: item.audience,
      status: item.status,
    })
    if (body.status !== 'sending' || item.status === 'completed') {
      return NextResponse.json({ success: true, item }, { status: 201 })
    }

    try {
      const run = await InAppManagerService.executeBroadcast(item.id, {
        expectedCount: body.expectedCount,
        recordAudit: auditFirst(admin, 'in_app_notification_executed', 'in_app_broadcast', item.id),
      })
      const sent = (await InAppManagerService.getBroadcast(item.id)) ?? item
      return NextResponse.json({ success: true, item: sent, run }, { status: 201 })
    } catch (err) {
      // A repeated click finds the first one, which can finish while this one is being checked.
      const current = await InAppManagerService.getBroadcast(item.id).catch(() => null)
      if (current?.status === 'completed') return NextResponse.json({ success: true, item: current }, { status: 201 })
      // The row exists by now, so the answer has to say so and name it.
      const reason = err instanceof RouteError ? err : new RouteError(500, 'SEND_FAILED', 'Sending stopped because of an error.')
      if (reason !== err) {
        await logAdminRouteFailure({
          operation: 'admin.notifications.in_app.post',
          summary: 'An in-app notification was saved but could not be sent',
          error: err,
          userId: admin.userId,
        })
      }
      throw new RouteError(reason.status, reason.code, `The notification is saved but not fully sent. ${reason.message}`, {
        ...reason.extra,
        itemId: item.id,
      })
    }
  }
)
