import { NextResponse } from 'next/server'
import { updateAnnouncementSchema } from '@/lib/admin/announcement-schemas'
import { AnnouncementsService, SCHEDULED_NOTICE } from '@/lib/admin/announcements-service'
import { auditFirst } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.id.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/announcements/[id]',
  },
  async ({ params }) => {
    const announcement = await AnnouncementsService.getAnnouncement(requireUuidParam(params.id))
    return NextResponse.json({ success: true, announcement })
  }
)

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.id.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/announcements/[id]',
    body: updateAnnouncementSchema,
  },
  async ({ actor, params, body }) => {
    const id = requireUuidParam(params.id)
    const admin = requireAdmin(actor)
    const announcement = await AnnouncementsService.updateAnnouncement(id, body)
    await logAdminAction(admin.userId, admin.email, 'announcement_updated', 'system_announcements', id, {
      title: announcement.title,
      status: announcement.status,
    })
    return NextResponse.json({
      success: true,
      announcement,
      ...(announcement.status === 'scheduled' ? { notice: SCHEDULED_NOTICE } : {}),
    })
  }
)

export const DELETE = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.id.delete',
    domain: 'admin',
    summary: 'Unexpected failure in DELETE /api/admin/announcements/[id]',
  },
  async ({ actor, params }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'announcement_deleted', 'system_announcements', id)
    await AnnouncementsService.deleteAnnouncement(id, recordAudit)
    return NextResponse.json({ success: true, message: 'Announcement deleted.' })
  }
)
