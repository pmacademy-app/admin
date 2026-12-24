import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { ModerationService } from '@/lib/admin/moderation-service'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { CAPSTONE_PASS_SCORE, capstoneReviewSchema, requirementsBelowPass, validateRubricScores } from '@/lib/capstones/rubric'
import { createServiceRoleClient } from '@/lib/supabase'

const reviewBodySchema = capstoneReviewSchema.and(
  z.object({
    /** The `submittedAt` of the version on screen, so a newer one is never reviewed unseen. */
    expectedSubmittedAt: z.iso.datetime({ offset: true }).optional(),
    /** The state on screen, so a decision someone else made since is never undone unseen. */
    expectedStatus: z.enum(['draft', 'submitted', 'reviewed']).optional(),
    expectedIsPublic: z.boolean().optional(),
    /** False saves the review without an email. The learner still gets the note in the app. */
    emailLearner: z.boolean().optional(),
  })
)

const GONE = 'That capstone no longer exists. Refresh the list.'

export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.capstones.id.review.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/capstones/[id]/review',
    body: reviewBodySchema,
  },
  async ({ actor, body, params }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)

    // The rubric depends on the module, so the module is read before the scores can be checked.
    const { data: submission, error } = await createServiceRoleClient()
      .from('capstone_submissions')
      .select('id, module_slug, brief_version')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new Error('Failed to read capstone submission.')
    if (!submission) throw new RouteError(404, 'NOT_FOUND', GONE)

    const rubric = validateRubricScores(submission.module_slug, body.scores, submission.brief_version)
    if (!rubric.valid) {
      throw new RouteError(400, 'INVALID_RUBRIC_SCORES', rubric.error ?? 'Invalid rubric scores.')
    }

    const below = requirementsBelowPass(submission.module_slug, body.scores, submission.brief_version)
    if (body.action === 'approve' && below.length > 0) {
      throw new RouteError(
        400,
        'BELOW_PASS_SCORE',
        `To approve, score at least ${CAPSTONE_PASS_SCORE} on every part. Below that now: ${below.join(', ')}.`
      )
    }

    const outcome = await ModerationService.reviewCapstone(admin.userId, admin.email, id, body)
    switch (outcome.status) {
      case 'not_found':
        throw new RouteError(404, 'NOT_FOUND', GONE)
      case 'conflict':
        throw new RouteError(
          409,
          'CONFLICT',
          'This capstone changed while you were reviewing it, so your review was not saved. Reload it and review again.',
          { current: outcome.current }
        )
      case 'failed':
        throw new RouteError(500, 'INTERNAL_ERROR', 'The review could not be saved. Try again in a minute.')
      case 'ok':
        revalidateAdminShell()
        return NextResponse.json({
          success: true,
          status: 'reviewed',
          isPublic: outcome.isPublic,
          feedbackStored: outcome.feedbackStored,
          learnerCachePurged: outcome.learnerCachePurged,
        })
    }
  }
)
