import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { addBuilderNote, isUuid } from '@/lib/admin/builders-service'
import { requireAdmin } from '@/lib/api/actor'
import type { AdminBuilderContributionResponse } from '@/lib/api/contracts/admin'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { contributionNoteSchema } from '@/lib/builders/contribution-schema'

/** Adds an internal admin note (1 to 4000 characters) to a contribution's history. */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.builders.contributions.id.notes.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/builders/contributions/[id]/notes',
    body: contributionNoteSchema,
  },
  async ({ actor, body, params }) => {
    const admin = requireAdmin(actor)
    const { id } = params
    if (!isUuid(id)) {
      throw new RouteError(400, 'INVALID_ID', 'That contribution id is not valid.')
    }

    const outcome = await addBuilderNote({
      id,
      body: body.body,
      actor: { userId: admin.userId, email: admin.email },
    })

    if (outcome.result === 'not_found') {
      throw new RouteError(404, 'NOT_FOUND', 'Contribution not found.')
    }
    if (outcome.result !== 'ok') {
      throw new Error('builders note add failed')
    }

    revalidatePath('/admin/builders')
    const payload: AdminBuilderContributionResponse = {
      success: true,
      contribution: outcome.contribution,
      auditRecorded: outcome.auditRecorded,
    }
    return NextResponse.json(payload)
  }
)
