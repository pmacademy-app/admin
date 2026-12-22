import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { logAdminAction } from '@/lib/admin/guard'
import { isSendableTemplate, NOT_SENDABLE_REASON } from '@/lib/admin/template-gate'
import { createTemplateSchema } from '@/lib/admin/template-schemas'
import { createTemplate } from '@/lib/admin/template-service'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** POST /api/admin/notifications/templates: a new HTML template */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.templates.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/templates',
    body: createTemplateSchema,
  },
  async ({ actor, body: { key, name, category, ...content } }) => {
    const admin = requireAdmin(actor)
    const data = await createTemplate({ key, category, content })
    await logAdminAction(admin.userId, admin.email, 'notification_template_created', 'notification_template', key, {
      templateKey: key,
      name: name || key,
      subjectLine: content.subjectLine,
      category,
    })
    revalidatePath('/admin/communications')

    const sendable = isSendableTemplate(key)
    return NextResponse.json({
      success: true,
      message: sendable ? 'Template saved.' : `Template saved. ${NOT_SENDABLE_REASON}`,
      data: { ...data, sendable },
    })
  }
)
