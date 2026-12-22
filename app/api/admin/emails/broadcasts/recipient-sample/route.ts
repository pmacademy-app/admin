import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRoute } from '@/lib/api/with-route'
import { audienceFiltersSchema } from '@/lib/admin/audience-filter-schema'
import { BroadcastService } from '@/lib/admin/broadcast-service'

export const runtime = 'nodejs'

const bodySchema = z.object({
  filters: audienceFiltersSchema.default({}),
  templateKey: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

/** POST /api/admin/emails/broadcasts/recipient-sample: some of the people a send would reach */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.recipient_sample.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/broadcasts/recipient-sample',
    body: bodySchema,
  },
  async ({ body }) => {
    const people = await BroadcastService.previewRecipientSample(body.filters, body.limit, body.templateKey)
    const sample = people.map(({ id, name, email, career_role, onboarding_completed }) => ({
      id,
      name,
      email,
      career_role,
      onboarding_completed,
    }))
    return NextResponse.json({ success: true, sample, count: sample.length })
  }
)
