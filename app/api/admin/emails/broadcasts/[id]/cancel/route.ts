import { NextResponse } from 'next/server'
import { logAdminAction } from '@/lib/admin/guard'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'
import { BroadcastService } from '@/lib/admin/broadcast-service'

export const runtime = 'nodejs'

/**
 * POST /api/admin/emails/broadcasts/[id]/cancel: cancel and stop the emails still waiting.
 * No rate limit, and the audit row comes after: cancelling must always work.
 */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.id.cancel.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/broadcasts/[id]/cancel',
  },
  async ({ actor, params }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)
    const { stoppedEmails } = await BroadcastService.cancelBroadcast(id)

    await logAdminAction(admin.userId, admin.email || '', 'CANCEL_BROADCAST', 'email_broadcasts', id, { stoppedEmails })
    return NextResponse.json({
      success: true,
      stoppedEmails,
      message:
        stoppedEmails > 0
          ? `Broadcast cancelled. ${stoppedEmails} waiting ${stoppedEmails === 1 ? 'email' : 'emails'} will not go out.`
          : 'Broadcast cancelled. No emails were waiting.',
    })
  }
)
