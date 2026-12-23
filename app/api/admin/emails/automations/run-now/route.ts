import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { DIGEST_TYPES, runDigest } from '@/lib/admin/digest-run'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const bodySchema = z.object({
  type: z.enum(DIGEST_TYPES, 'Only the weekly recap and the daily reminder can be run from here.'),
})

/** POST /api/admin/emails/automations/run-now: runs the real job on the learner site */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.automations.run_now.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/automations/run-now',
    body: bodySchema,
    rateLimit: sendLimit('digest_run', 3),
  },
  async ({ actor, body: { type } }) => {
    const recordAudit = auditFirst(requireAdmin(actor), 'digest_run_now_triggered', 'system_settings', type)
    return NextResponse.json({ success: true, ...(await runDigest(type, recordAudit)) })
  }
)
