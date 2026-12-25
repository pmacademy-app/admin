import { NextResponse } from 'next/server'
import { z } from 'zod'
import { audienceFiltersSchema } from '@/lib/admin/audience-filter-schema'
import { campaignContentSchema } from '@/lib/admin/campaign'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'
import { BroadcastService } from '@/lib/admin/broadcast-service'
import { assertNoSubjectOverride } from '@/lib/admin/template-gate'
import { clampPagination, paginated } from '@/lib/api/pagination'

export const runtime = 'nodejs'

const createSchema = z.object({
  name: z.string({ error: 'Give the broadcast a name.' }).trim().min(1, 'Give the broadcast a name.').max(200),
  description: z.string().trim().max(1000).optional(),
  template_key: z.string({ error: 'Pick a template.' }).trim().min(1, 'Pick a template.').max(120),
  subject_override: z.string().nullish(),
  batch_size: z.number().int().min(1).max(500).optional(),
  recipient_filters: audienceFiltersSchema.optional(),
  content: campaignContentSchema.optional(),
})

/** GET /api/admin/emails/broadcasts: paginated broadcast list */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/emails/broadcasts',
  },
  async ({ request }) => {
    const { searchParams } = new URL(request.url)
    // B13-B: this route used `page`/`pageSize` while every other list used
    // `page`/`limit`. Both legacy names are still accepted so an already-deployed
    // admin console keeps working through the rollout, but the bound and the
    // envelope are now the shared ones.
    const legacyPage = Number(searchParams.get('page'))
    const legacyPageSize = searchParams.get('pageSize')
    const requestedLimit = searchParams.get('limit') ?? legacyPageSize

    const window = clampPagination({
      limit: requestedLimit,
      offset:
        searchParams.get('offset') ??
        (Number.isFinite(legacyPage) && legacyPage > 1
          ? (legacyPage - 1) * clampPagination({ limit: requestedLimit }).limit
          : null),
    })

    const pageNumber = Math.floor(window.offset / window.limit) + 1
    const result = await BroadcastService.listBroadcasts(pageNumber, window.limit)

    // `data` keeps its original shape: AdminBroadcastsView reads
    // `data.broadcasts`/`data.totalPages`, and the contract envelope is added
    // alongside it rather than replacing it. The page can be another one than asked for.
    const shown = { limit: result.pageSize, offset: (result.page - 1) * result.pageSize }
    const body = paginated(result.broadcasts, shown, result.total)
    return NextResponse.json({ success: true, ...body, data: result })
  }
)

/** POST /api/admin/emails/broadcasts: save a new draft. Scheduling and sending are separate calls. */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.broadcasts.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/broadcasts',
    body: createSchema,
  },
  async ({ actor, body: { subject_override, ...draft } }) => {
    const admin = requireAdmin(actor)
    assertNoSubjectOverride(subject_override)
    const broadcast = await BroadcastService.createBroadcast({ ...draft, created_by: admin.userId })

    await logAdminAction(admin.userId, admin.email || '', 'CREATE_BROADCAST', 'email_broadcasts', broadcast.id, {
      name: broadcast.name,
      template_key: broadcast.template_key,
    })

    return NextResponse.json({ success: true, data: broadcast }, { status: 201 })
  }
)
