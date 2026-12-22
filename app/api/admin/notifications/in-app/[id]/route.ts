import { NextResponse } from 'next/server'
import { auditFirst } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { updateInAppSchema } from '@/lib/admin/in-app-schemas'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.id.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/notifications/in-app/[id]',
  },
  async ({ params }) => {
    const item = await InAppManagerService.getBroadcast(requireUuidParam(params.id))
    if (!item) {
      throw new RouteError(404, 'NOT_FOUND', 'This notification no longer exists. Refresh the list.')
    }
    return NextResponse.json({ success: true, item })
  }
)

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.id.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/notifications/in-app/[id]',
    body: updateInAppSchema,
  },
  async ({ actor, params, body }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)
    const item = await InAppManagerService.updateBroadcast(id, body)

    await logAdminAction(admin.userId, admin.email || '', 'in_app_notification_updated', 'in_app_broadcast', id, body)
    return NextResponse.json({ success: true, item })
  }
)

export const DELETE = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.id.delete',
    domain: 'admin',
    summary: 'Unexpected failure in DELETE /api/admin/notifications/in-app/[id]',
  },
  async ({ actor, params }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'in_app_notification_deleted', 'in_app_broadcast', id)
    await InAppManagerService.deleteBroadcast(id, recordAudit)
    return NextResponse.json({ success: true })
  }
)
