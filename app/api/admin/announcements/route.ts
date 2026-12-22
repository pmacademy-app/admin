import { NextResponse } from 'next/server'
import { announcementListQuery, createAnnouncementSchema } from '@/lib/admin/announcement-schemas'
import { AnnouncementsService, SCHEDULED_NOTICE } from '@/lib/admin/announcements-service'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/announcements',
    query: announcementListQuery,
  },
  async ({ query }) => NextResponse.json({ success: true, ...(await AnnouncementsService.getAnnouncements(query)) })
)

export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.announcements.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/announcements',
    body: createAnnouncementSchema,
  },
  async ({ actor, body }) => {
    const admin = requireAdmin(actor)
    const announcement = await AnnouncementsService.createAnnouncement(body, admin.userId)
    await logAdminAction(admin.userId, admin.email, 'announcement_created', 'system_announcements', announcement.id, {
      title: announcement.title,
      status: announcement.status,
      target: announcement.targetAudience,
    })
    return NextResponse.json({
      success: true,
      announcement,
      ...(announcement.status === 'scheduled' ? { notice: SCHEDULED_NOTICE } : {}),
    })
  }
)
