import { NextResponse } from 'next/server'
import { z } from 'zod'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { auditFirst } from '@/lib/admin/comms-route'
import { blockAddresses } from '@/lib/admin/email-block'
import { uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

const bodySchema = z.object({
  ids: z
    .array(uuidSchema, 'Select at least one email.')
    .min(1, 'Select at least one email.')
    .max(100, 'Select at most 100 emails.'),
})

/** POST /api/admin/emails/queue/block: never email the addresses of these emails again */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.block.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/queue/block',
    body: bodySchema,
  },
  async ({ actor, body }) => {
    const recordAudit = auditFirst(requireAdmin(actor), 'email_address_blocked', 'email_queue')
    const result = await blockAddresses(body.ids, recordAudit)
    revalidateAdminShell()
    return NextResponse.json({ success: true, ...result })
  }
)
