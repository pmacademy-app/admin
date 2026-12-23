import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { CommunicationsService } from '@/lib/admin/communications-service'
import { auditFirst } from '@/lib/admin/comms-route'
import { saveTemplateSchema } from '@/lib/admin/template-schemas'
import { saveTemplate } from '@/lib/admin/template-service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.templates.key.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/notifications/templates/[key]',
  },
  async ({ params: { key } }) => {
    const detail = await CommunicationsService.getTemplateDetail(key)
    if (!detail) throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Refresh the list.')
    return NextResponse.json({ success: true, data: detail })
  }
)

/** PATCH /api/admin/notifications/templates/[key]: saves a draft, or publishes a new version */
export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.templates.key.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/notifications/templates/[key]',
    body: saveTemplateSchema,
  },
  async ({ actor, params: { key }, body: { status, expectedVersion, ...content } }) => {
    const isPublished = status === 'published'
    const action = isPublished ? 'notification_template_published' : 'notification_template_draft_saved'
    const recordAudit = auditFirst(requireAdmin(actor), action, 'notification_template', key)
    const version = await saveTemplate({ key, status, content, expectedVersion }, recordAudit)

    revalidatePath('/admin/communications')
    revalidatePath(`/admin/communications/templates/${key}`)
    return NextResponse.json({
      success: true,
      message: isPublished ? `Version ${version.version} is published.` : `Draft saved as version ${version.version}.`,
      data: version,
    })
  }
)
