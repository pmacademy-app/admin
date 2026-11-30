import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { isUuid, setBuilderStatus } from '@/lib/admin/builders-service'
import { requireAdmin } from '@/lib/api/actor'
import type { AdminBuilderContributionResponse } from '@/lib/api/contracts/admin'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { contributionStatusChangeSchema } from '@/lib/builders/contribution-schema'

/**
 * Moves a Builders contribution to a new status. The body names the status the admin saw
 * (`expectedStatus`); the RPC applies the change only while the row is still there, so a
 * stale screen gets 409 instead of overwriting someone else's decision.
 */
export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.builders.contributions.id.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/builders/contributions/[id]',
    body: contributionStatusChangeSchema,
  },
  async ({ actor, body, params }) => {
    const admin = requireAdmin(actor)
    const { id } = params
    if (!isUuid(id)) {
      throw new RouteError(400, 'INVALID_ID', 'That contribution id is not valid.')
    }

    const outcome = await setBuilderStatus({
      id,
      expectedStatus: body.expectedStatus,
      toStatus: body.toStatus,
      reason: body.reason,
      outcomeNote: body.outcomeNote,
      actor: { userId: admin.userId, email: admin.email },
    })

    switch (outcome.result) {
      case 'ok': {
        revalidatePath('/admin/builders')
        const payload: AdminBuilderContributionResponse = {
          success: true,
          contribution: outcome.contribution,
          auditRecorded: outcome.auditRecorded,
        }
        return NextResponse.json(payload)
      }
      case 'not_found':
        throw new RouteError(404, 'NOT_FOUND', 'Contribution not found.')
      case 'stale':
        throw new RouteError(
          409,
          'STALE',
          'This contribution was changed by someone else since you opened it. Reload to see the latest status.'
        )
      case 'invalid_transition':
        throw new RouteError(400, 'INVALID_TRANSITION', 'That status change is not allowed.')
      case 'reason_required':
        throw new RouteError(400, 'REASON_REQUIRED', 'Please add a reason for this change.')
      case 'outcome_required':
        throw new RouteError(400, 'OUTCOME_REQUIRED', 'Please add a short note on what shipped.')
      default:
        throw new Error('builders status change failed')
    }
  }
)
