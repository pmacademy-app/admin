import { NextResponse } from 'next/server'
import { pauseAnnouncementSchema } from '@/lib/admin/announcement-schemas'
import { AnnouncementsService } from '@/lib/admin/announcements-service'
import { auditFirst } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

/** POST /api/admin/announcements/[id]/pause: hides it, or with `paused: false` shows it again */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.id.pause.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/announcements/[id]/pause',
    body: pauseAnnouncementSchema,
  },
  async ({ actor, params, body: { paused } }) => {
    const id = requireUuidParam(params.id)
    const admin = requireAdmin(actor)
    if (!paused) {
      const recordAudit = auditFirst(admin, 'announcement_resumed', 'system_announcements', id)
      const announcement = await AnnouncementsService.publishAnnouncement(id, recordAudit)
      return NextResponse.json({ success: true, announcement, message: 'The announcement is live again.' })
    }
    const announcement = await AnnouncementsService.pauseAnnouncement(id)
    await logAdminAction(admin.userId, admin.email, 'announcement_paused', 'system_announcements', id, {
      title: announcement.title,
    })
    return NextResponse.json({ success: true, announcement, message: 'The announcement is paused. Learners no longer see it.' })
  }
)
