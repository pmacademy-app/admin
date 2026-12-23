import { NextResponse } from 'next/server'
import { withRoute } from '@/lib/api/with-route'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { inAppTargetSchema } from '@/lib/admin/in-app-schemas'

export const runtime = 'nodejs'

/** POST /api/admin/notifications/in-app/recipient-count: how many people a send would reach */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.recipient_count.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/in-app/recipient-count',
    body: inAppTargetSchema,
  },
  async ({ body }) => {
    const { length: count } = await InAppManagerService.resolveRecipients(body)
    return NextResponse.json({ success: true, count, audience: body.audience })
  }
)
