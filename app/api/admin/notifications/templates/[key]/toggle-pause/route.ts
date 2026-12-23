import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { logAdminAction } from '@/lib/admin/guard'
import { pauseTemplateSchema } from '@/lib/admin/template-schemas'
import { setTemplatePaused } from '@/lib/admin/template-service'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** POST /api/admin/notifications/templates/[key]/toggle-pause: switches one email on or off */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.templates.key.toggle_pause.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/templates/[key]/toggle-pause',
    body: pauseTemplateSchema,
  },
  async ({ actor, params: { key }, body: { paused } }) => {
    const admin = requireAdmin(actor)
    await setTemplatePaused(key, paused)
    await logAdminAction(
      admin.userId,
      admin.email,
      paused ? 'notification_paused' : 'notification_resumed',
      'notification_template',
      key,
      { templateKey: key, paused }
    )
    revalidatePath('/admin/communications')
    revalidatePath(`/admin/communications/templates/${key}`)
    return NextResponse.json({
      success: true,
      message: paused ? 'This email is paused. Learners no longer get it.' : 'This email is on again.',
      status: paused ? 'paused' : 'published',
      enabled: !paused,
    })
  }
)
