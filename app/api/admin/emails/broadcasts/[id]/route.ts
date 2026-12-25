import { NextResponse } from 'next/server'
import { z } from 'zod'
import { audienceFiltersSchema } from '@/lib/admin/audience-filter-schema'
import { campaignContentSchema } from '@/lib/admin/campaign'
import { auditFirst } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { BroadcastService } from '@/lib/admin/broadcast-service'

export const runtime = 'nodejs'

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Give the broadcast a name.').max(200).optional(),
  description: z.string().trim().max(1000).optional(),
  template_key: z.string().trim().min(1, 'Pick a template.').max(120).optional(),
  subject_override: z
    .string()
    .nullish()
    .transform((value) => (value === null ? '' : value)),
  batch_size: z.number().int().min(1).max(500).optional(),
  recipient_filters: audienceFiltersSchema.optional(),
  content: campaignContentSchema.optional(),
})

/** GET /api/admin/emails/broadcasts/[id]: get broadcast detail */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.id.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/emails/broadcasts/[id]',
  },
  async ({ params }) => {
    const broadcast = await BroadcastService.getBroadcast(requireUuidParam(params.id))
    if (!broadcast) {
      throw new RouteError(404, 'NOT_FOUND', 'This broadcast no longer exists. Refresh the list.')
    }
    return NextResponse.json({ success: true, data: broadcast })
  }
)

/** PATCH /api/admin/emails/broadcasts/[id]: update a draft broadcast */
export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.id.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/emails/broadcasts/[id]',
    body: updateSchema,
  },
  async ({ actor, params, body }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)
    await BroadcastService.updateBroadcast(id, body)

    await logAdminAction(admin.userId, admin.email || '', 'UPDATE_BROADCAST', 'email_broadcasts', id, {
      changed: Object.entries(body).flatMap(([field, value]) => (value === undefined ? [] : [field])),
    })
    return NextResponse.json({ success: true, message: 'Broadcast updated.' })
  }
)

/** DELETE /api/admin/emails/broadcasts/[id]: delete a draft broadcast */
export const DELETE = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.id.delete',
    domain: 'admin',
    summary: 'Unexpected failure in DELETE /api/admin/emails/broadcasts/[id]',
  },
  async ({ actor, params }) => {
    const id = requireUuidParam(params.id)
    await BroadcastService.deleteBroadcast(id, auditFirst(requireAdmin(actor), 'DELETE_BROADCAST', 'email_broadcasts', id))
    return NextResponse.json({ success: true, message: 'Broadcast deleted.' })
  }
)
