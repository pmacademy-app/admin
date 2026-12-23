import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRoute } from '@/lib/api/with-route'
import { audienceFiltersSchema } from '@/lib/admin/audience-filter-schema'
import { BroadcastService } from '@/lib/admin/broadcast-service'

export const runtime = 'nodejs'

const bodySchema = z.object({
  filters: audienceFiltersSchema.default({}),
  /** Marketing templates only go to people who opted in, so the count depends on it. */
  templateKey: z.string().trim().min(1).max(120).optional(),
})

/** POST /api/admin/emails/broadcasts/recipient-count: how many people a send would reach */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.recipient_count.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/broadcasts/recipient-count',
    body: bodySchema,
  },
  async ({ body }) => {
    const count = await BroadcastService.previewRecipientCount(body.filters, body.templateKey)
    return NextResponse.json({ success: true, count })
  }
)
