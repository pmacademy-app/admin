import { NextResponse } from 'next/server'
import { AnnouncementsService } from '@/lib/admin/announcements-service'
import { auditFirst } from '@/lib/admin/comms-route'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

/** POST /api/admin/announcements/[id]/publish: shows it to learners now */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.id.publish.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/announcements/[id]/publish',
  },
  async ({ actor, params }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'announcement_published', 'system_announcements', id)
    const announcement = await AnnouncementsService.publishAnnouncement(id, recordAudit)
    return NextResponse.json({ success: true, announcement, message: 'The announcement is live.' })
  }
)
