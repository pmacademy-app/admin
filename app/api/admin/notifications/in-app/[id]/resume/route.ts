import { NextResponse } from 'next/server'
import { sendLimit } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** Puts a paused notification back on its schedule, unless that time has passed. */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.id.resume.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/in-app/[id]/resume',
    rateLimit: sendLimit('in_app_resume'),
  },
  async ({ actor, params }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)
    await InAppManagerService.resumeBroadcast(id)

    await logAdminAction(admin.userId, admin.email || '', 'in_app_notification_resumed', 'in_app_broadcast', id)
    return NextResponse.json({ success: true, message: 'Notification scheduled again.' })
  }
)
