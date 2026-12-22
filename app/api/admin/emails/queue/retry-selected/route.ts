import { NextResponse } from 'next/server'
import { z } from 'zod'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { retrySelected } from '@/lib/admin/email-queue-retry'
import { uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const bodySchema = z.object({
  ids: z
    .array(uuidSchema, 'Select at least one email.')
    .min(1, 'Select at least one email.')
    .max(100, 'Select at most 100 emails.')
    .transform((ids) => [...new Set(ids)]),
})

/** POST /api/admin/emails/queue/retry-selected: puts the failed emails among `ids` back in the queue */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.retry_selected.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/queue/retry-selected',
    body: bodySchema,
    rateLimit: sendLimit('email_retry_selected'),
  },
  async ({ actor, body }) => {
    const recordAudit = auditFirst(requireAdmin(actor), 'email_queue_batch_retried', 'email_queue')
    try {
      return NextResponse.json({ success: true, ...(await retrySelected(body.ids, recordAudit)) })
    } finally {
      // A refused retry can still have marked emails as suppressed, which changes the failed count.
      revalidateAdminShell()
    }
  }
)
