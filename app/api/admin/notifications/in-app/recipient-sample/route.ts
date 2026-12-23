import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRoute } from '@/lib/api/with-route'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { inAppTargetSchema } from '@/lib/admin/in-app-schemas'
import { createServiceRoleClient } from '@/lib/supabase'

export const runtime = 'nodejs'

const bodySchema = inAppTargetSchema.extend({
  limit: z.coerce.number().int().min(1).max(20).default(5),
})

/** POST /api/admin/notifications/in-app/recipient-sample: some of the people a send would reach */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.recipient_sample.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/in-app/recipient-sample',
    body: bodySchema,
  },
  async ({ body: { limit, ...target } }) => {
    const ids = (await InAppManagerService.resolveRecipients(target)).slice(0, limit)
    if (ids.length === 0) return NextResponse.json({ success: true, users: [] })

    const { data, error } = await createServiceRoleClient()
      .from('users')
      .select('id, email, name, avatar_url, created_at')
      .in('id', ids)
    if (error) throw new Error(`Recipients could not be read: ${error.message}`)
    return NextResponse.json({ success: true, users: data ?? [] })
  }
)
