import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst, seenVersions, sendLimit } from '@/lib/admin/comms-route'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'
import { BroadcastService } from '@/lib/admin/broadcast-service'

export const runtime = 'nodejs'
export const maxDuration = 60

const bodySchema = z.object({
  expectedCount: z.number().int().min(0).optional(),
  confirmStale: z.boolean().optional(),
  ...seenVersions,
})

/** POST /api/admin/emails/broadcasts/[id]/execute: queue the broadcast for everyone who does not have it yet */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.id.execute.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/broadcasts/[id]/execute',
    body: bodySchema,
    rateLimit: sendLimit('broadcast_execute'),
  },
  async ({ actor, params, body }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'EXECUTE_BROADCAST_BATCH', 'email_broadcasts', id)
    const data = await BroadcastService.executeBroadcast(id, { ...body, recordAudit })
    return NextResponse.json({ success: true, data })
  }
)
