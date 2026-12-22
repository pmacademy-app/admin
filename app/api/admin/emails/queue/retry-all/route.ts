import { NextResponse } from 'next/server'
import { z } from 'zod'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { retryAllFailed, type FailedStatus } from '@/lib/admin/email-queue-retry'
import { FAILED_EMAIL_STATUSES } from '@/lib/admin/ops-signals'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const bodySchema = z.object({
  statusFilter: z
    .enum(['all', ...FAILED_EMAIL_STATUSES], 'Only failed emails can be sent again. Show all, failed or dead letter emails first.')
    .default('all'),
  limit: z.number().int().min(1).max(200).optional(),
})

/** POST /api/admin/emails/queue/retry-all: puts every email that failed in the last week back in the queue */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.retry_all.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/queue/retry-all',
    body: bodySchema,
    rateLimit: sendLimit('email_retry_all', 6),
  },
  async ({ actor, body: { statusFilter, limit } }) => {
    const statuses: readonly FailedStatus[] = statusFilter === 'all' ? FAILED_EMAIL_STATUSES : [statusFilter]
    const recordAudit = auditFirst(requireAdmin(actor), 'email_queue_retry_all', 'email_queue')
    try {
      return NextResponse.json({ success: true, ...(await retryAllFailed(statuses, limit, recordAudit)) })
    } finally {
      // A refused retry can still have marked emails as suppressed, which changes the failed count.
      revalidateAdminShell()
    }
  }
)
