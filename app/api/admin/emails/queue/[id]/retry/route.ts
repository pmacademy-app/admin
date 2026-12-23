import { NextResponse } from 'next/server'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { retryOne } from '@/lib/admin/email-queue-retry'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** POST /api/admin/emails/queue/[id]/retry: puts one email back in the queue */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.id.retry.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/queue/[id]/retry',
    rateLimit: sendLimit('email_retry_one', 30),
  },
  async ({ actor, params }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'email_queue_retried', 'email_queue', id)
    try {
      return NextResponse.json({ success: true, ...(await retryOne(id, recordAudit)) })
    } finally {
      // A refused retry can still have marked emails as suppressed, which changes the failed count.
      revalidateAdminShell()
    }
  }
)
