import { NextResponse } from 'next/server'
import { logAdminAction } from '@/lib/admin/guard'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'
import { BroadcastService, type CancelBroadcastResult } from '@/lib/admin/broadcast-service'
import { pluralize } from '@/lib/admin/format'

export const runtime = 'nodejs'
export const maxDuration = 60

function describeCancel({ stoppedEmails, inFlightEmails }: CancelBroadcastResult): string {
  const parts = ['Broadcast cancelled.']
  if (stoppedEmails) parts.push(`${pluralize(stoppedEmails, 'waiting email')} will not go out.`)
  if (inFlightEmails === 1) parts.push('1 email was already being sent and may still arrive.')
  if (inFlightEmails > 1) parts.push(`${inFlightEmails} emails were already being sent, so a few of them may still arrive.`)
  if (stoppedEmails + inFlightEmails === 0) parts.push('No emails were waiting.')
  return parts.join(' ')
}

/**
 * POST /api/admin/emails/broadcasts/[id]/cancel: cancel and stop the emails that are not sent yet.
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
    const { stoppedEmails, inFlightEmails } = await BroadcastService.cancelBroadcast(id)

    const counts = { stoppedEmails, inFlightEmails }
    await logAdminAction(admin.userId, admin.email || '', 'CANCEL_BROADCAST', 'email_broadcasts', id, counts)
    return NextResponse.json({ success: true, ...counts, message: describeCancel(counts) })
  }
)
