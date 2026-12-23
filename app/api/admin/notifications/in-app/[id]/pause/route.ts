import { NextResponse } from 'next/server'
import { logAdminAction } from '@/lib/admin/guard'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** Pause. No rate limit, and the audit row comes after: pausing must always work. */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.id.pause.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/in-app/[id]/pause',
  },
  async ({ actor, params }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)
    await InAppManagerService.pauseBroadcast(id)

    await logAdminAction(admin.userId, admin.email || '', 'in_app_notification_paused', 'in_app_broadcast', id)
    return NextResponse.json({ success: true, message: 'Notification paused.' })
  }
)
