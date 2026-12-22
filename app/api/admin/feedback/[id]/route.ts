import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import {
  FEEDBACK_STATUSES,
  FeedbackAdminService,
  TESTIMONIAL_ACTIONS,
  type FeedbackStatusOutcome,
  type TestimonialOutcome,
} from '@/lib/admin/feedback-service'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

/** The learner form keeps at most this many characters. */
const MAX_CONTENT = 3000

const testimonialContent = z.string().trim().max(MAX_CONTENT, `Keep the text under ${MAX_CONTENT} characters.`)

/** What the list showed. Only compared with the row, so it may be a status that is not offered here. */
const expectedStatus = z.string().max(40).optional()
const expectedTestimonial = { expectedStatus, expectedIsPublished: z.boolean().optional() }

const changeSchema = z.discriminatedUnion(
  'action',
  [
    z
      .object({
        action: z.literal('update_status'),
        status: z.enum(FEEDBACK_STATUSES, { error: `Status must be one of: ${FEEDBACK_STATUSES.join(', ')}.` }),
        expectedStatus,
      })
      .strict(),
    z
      .object({
        action: z.literal('edit'),
        updatedContent: testimonialContent.min(1, 'A testimonial cannot be empty.'),
        ...expectedTestimonial,
      })
      .strict(),
    z
      .object({
        action: z.enum(TESTIMONIAL_ACTIONS).exclude(['edit']),
        updatedContent: testimonialContent.optional(),
        ...expectedTestimonial,
      })
      .strict(),
  ],
  { error: `Action must be one of: update_status, ${TESTIMONIAL_ACTIONS.join(', ')}.` }
)

function failure(outcome: Exclude<TestimonialOutcome | FeedbackStatusOutcome, { status: 'ok' }>): RouteError {
  if (outcome.status === 'conflict') {
    return new RouteError(
      409,
      'CONFLICT',
      'Someone else changed this since you loaded the list, so nothing was saved. Refresh the list and decide again.',
      { current: outcome.current }
    )
  }
  return outcome.status === 'not_found'
    ? new RouteError(404, 'NOT_FOUND', 'That item no longer exists. Refresh the list.')
    : new RouteError(500, 'ADMIN_FEEDBACK_FAILED', 'The change could not be saved. Try again in a minute.')
}

/**
 * PATCH /api/admin/feedback/[id]
 *
 * `update_status` works on private feedback (`user_feedback`); every other action works on a
 * testimonial. The id is looked up in that table only, so the wrong kind of id is a 404.
 * When the state the admin was looking at is sent along and is no longer true, nothing changes
 * and the answer is a 409 with the current state.
 */
export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.feedback.id.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/feedback/[id]',
    body: changeSchema,
  },
  async ({ actor, body, params }) => {
    const admin = requireAdmin(actor)
    const id = requireUuidParam(params.id)

    if (body.action === 'update_status') {
      const outcome = await FeedbackAdminService.updateFeedbackStatus(
        admin.userId,
        admin.email,
        id,
        body.status,
        body.expectedStatus
      )
      if (outcome.status !== 'ok') throw failure(outcome)
      revalidateAdminShell()
      return NextResponse.json({ success: true, newStatus: body.status })
    }

    const outcome = await FeedbackAdminService.moderateTestimonial(
      admin.userId,
      admin.email,
      id,
      body.action,
      body.updatedContent,
      { status: body.expectedStatus, isPublished: body.expectedIsPublished }
    )
    if (outcome.status !== 'ok') throw failure(outcome)
    revalidateAdminShell()
    return NextResponse.json({
      success: true,
      status: outcome.testimonialStatus,
      isPublished: outcome.isPublished,
      learnerCachePurged: outcome.learnerCachePurged,
    })
  }
)
