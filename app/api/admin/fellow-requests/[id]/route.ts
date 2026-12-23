import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { FellowRequestAdminService } from '@/lib/admin/fellow-request-service'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

const decisionSchema = z
  .object({
    decision: z.enum(['approved', 'rejected'], { error: 'Decision must be approved or rejected.' }),
    /** Shown to the learner in the notification, so it is kept short. */
    rejectionReason: z.string().trim().max(500, 'Keep the reason under 500 characters.').nullish(),
  })
  .strict()

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.fellow_requests.id.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/fellow-requests/[id]',
    body: decisionSchema,
  },
  async ({ actor, body, params }) => {
    const admin = requireAdmin(actor)
    const outcome = await FellowRequestAdminService.reviewRequest(
      admin.userId,
      admin.email,
      requireUuidParam(params.id),
      body.decision,
      body.rejectionReason ?? undefined
    )

    switch (outcome.status) {
      case 'not_found':
        throw new RouteError(404, 'NOT_FOUND', 'That request no longer exists. Refresh the list.')
      case 'conflict':
        throw new RouteError(409, 'CONFLICT', `This request was already ${outcome.currentStatus}. Refresh the list.`, {
          current: { status: outcome.currentStatus },
        })
      case 'portfolio_private':
        throw new RouteError(
          409,
          'PORTFOLIO_PRIVATE',
          'Fellow status needs a public portfolio, and this one is private. Ask the learner to make it public, or reject the request.'
        )
      case 'not_recorded':
        throw new RouteError(
          503,
          'AUDIT_FAILED',
          'This was not done, because it could not be recorded in the audit log. Try again in a minute.'
        )
      case 'failed':
        throw new RouteError(
          500,
          'ADMIN_FELLOW_REQUEST_FAILED',
          'The decision could not be saved. Refresh the list, then try again.'
        )
      case 'ok':
        revalidateAdminShell()
        return NextResponse.json({ success: true, status: body.decision })
    }
  }
)
