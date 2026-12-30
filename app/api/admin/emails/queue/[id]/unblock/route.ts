import { NextResponse } from 'next/server'
import { auditFirst } from '@/lib/admin/comms-route'
import { unblockAddress } from '@/lib/admin/email-block'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** POST /api/admin/emails/queue/[id]/unblock: the address of this email may get email again */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.id.unblock.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/queue/[id]/unblock',
  },
  async ({ actor, params }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'email_address_unblocked', 'email_queue', id)
    return NextResponse.json({ success: true, ...(await unblockAddress(id, recordAudit)) })
  }
)
