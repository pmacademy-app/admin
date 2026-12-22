import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { sendProductionEmail } from '@/lib/admin/production-send'
import { uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const REQUIRED = 'targetUserId and templateKey are required'

const bodySchema = z.object({
  targetUserId: uuidSchema,
  templateKey: z.string({ error: REQUIRED }).trim().min(1, REQUIRED).max(120),
  customVariables: z
    .record(z.string().max(80), z.union([z.string().max(5000), z.number(), z.boolean()]))
    .refine((values) => Object.keys(values).length <= 30, 'Too many values.')
    .optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
})

/** POST /api/admin/emails/production-send: one real email to one learner */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.production_send.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/production-send',
    body: bodySchema,
    rateLimit: sendLimit('production_send', 20),
  },
  async ({ actor, body }) => {
    const admin = requireAdmin(actor)
    const recordAudit = auditFirst(admin, 'SEND_PRODUCTION_EMAIL', 'user', body.targetUserId)
    const result = await sendProductionEmail({ ...body, adminId: admin.userId }, recordAudit)
    return NextResponse.json({ success: true, ...result })
  }
)
