import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst, seenVersions, sendLimit } from '@/lib/admin/comms-route'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'
import { BroadcastService } from '@/lib/admin/broadcast-service'

export const runtime = 'nodejs'

const bodySchema = z.object({
  scheduledAt: z.iso.datetime({ offset: true, error: 'Pick a date and time in the future.' }),
  expectedCount: z.number().int().min(0).optional(),
  repeat: z.enum(['weekly', 'monthly']).nullish(),
  ...seenVersions,
})

/** POST /api/admin/emails/broadcasts/[id]/schedule: the learner site sends it at this time */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.id.schedule.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/broadcasts/[id]/schedule',
    body: bodySchema,
    rateLimit: sendLimit('broadcast_schedule'),
  },
  async ({ actor, params, body: { scheduledAt, ...confirmed } }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'SCHEDULE_BROADCAST', 'email_broadcasts', id)
    const { recipientCount } = await BroadcastService.scheduleBroadcast(id, scheduledAt, { ...confirmed, recordAudit })
    return NextResponse.json({
      success: true,
      scheduledAt,
      recipientCount,
      message: `Scheduled for ${recipientCount} ${recipientCount === 1 ? 'person' : 'people'}.`,
    })
  }
)
