import { NextResponse } from 'next/server'
import { z } from 'zod'

import { bulkItems, bulkMessage } from '@/lib/admin/bulk-status'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { FEEDBACK_STATUSES, FeedbackAdminService } from '@/lib/admin/feedback-service'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

/** `update_status` is for private feedback, `reject` for testimonials. There is no bulk publish. */
const bodySchema = z.discriminatedUnion(
  'action',
  [
    z
      .object({
        action: z.literal('update_status'),
        status: z.enum(FEEDBACK_STATUSES, { error: `Status must be one of: ${FEEDBACK_STATUSES.join(', ')}.` }),
        items: bulkItems({}),
      })
      .strict(),
    z.object({ action: z.literal('reject'), items: bulkItems({ expectedIsPublished: z.boolean() }) }).strict(),
  ],
  { error: 'Action must be update_status or reject.' }
)

/** POST /api/admin/feedback/bulk */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.feedback.bulk.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/feedback/bulk',
    body: bodySchema,
  },
  async ({ actor, body }) => {
    const admin = requireAdmin(actor)

    if (body.action === 'update_status') {
      const result = await FeedbackAdminService.updateFeedbackStatuses(admin.userId, admin.email, body.status, body.items)
      revalidateAdminShell()
      return NextResponse.json({ success: true, ...result, message: bulkMessage(result) })
    }

    const { learnerCacheStale, ...result } = await FeedbackAdminService.rejectTestimonials(
      admin.userId,
      admin.email,
      body.items
    )
    revalidateAdminShell()
    const stale = learnerCacheStale ? ' The website can still show them for up to an hour.' : ''
    return NextResponse.json({ success: true, ...result, message: bulkMessage(result, 'rejected') + stale })
  }
)
