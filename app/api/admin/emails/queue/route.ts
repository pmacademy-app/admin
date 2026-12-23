import { NextResponse } from 'next/server'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { emailQueueNotice, runEmailQueue } from '@/lib/admin/cron-trigger'
import { AdminConsoleService } from '@/lib/admin/service'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const RUN_TIMEOUT_MS = 50_000

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/emails/queue',
  },
  async () => {
    const queueOverview = await AdminConsoleService.getEmailQueueOverview()
    return NextResponse.json({ success: true, queue: queueOverview })
  }
)

/** POST /api/admin/emails/queue: asks the learner site to send what is waiting now */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/queue',
    rateLimit: sendLimit('email_queue_run', 6),
  },
  async ({ actor }) => {
    await auditFirst(requireAdmin(actor), 'trigger_email_queue_processing', 'queue')({})
    const run = await runEmailQueue(RUN_TIMEOUT_MS)
    revalidateAdminShell()

    const isCounted = run.state === 'finished' && run.delivered !== null && run.failed !== null
    return NextResponse.json({
      success: true,
      state: run.state,
      // Null when the learner site did not report numbers. Never shown as zero.
      result: isCounted ? { delivered: run.delivered, failed: run.failed } : null,
      message: isCounted ? `Queue run finished: ${run.delivered} delivered, ${run.failed} failed.` : emailQueueNotice(run),
    })
  }
)
