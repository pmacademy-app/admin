import { NextResponse } from 'next/server'
import { z } from 'zod'

import { triggerLearnerCron, type CronTriggerResult } from '@/lib/admin/cron-trigger'
import { requireAdmin } from '@/lib/api/actor'
import type { AdminLifecyclePreviewResponse } from '@/lib/api/contracts/admin'
import { RouteError, withRoute } from '@/lib/api/with-route'

const previewQuerySchema = z.object({
  /** 'true' counts every learner rather than only those in their delivery hour right now. */
  force: z.string().optional(),
})

export const maxDuration = 60

const counts = z.record(z.string(), z.number())

/** The learner site's dry-run answer. The defaults cover a learner site that is older than this console. */
const learnerAnswerSchema = z.object({
  success: z.literal(true),
  dryRun: z.literal(true),
  queuedBySequence: counts,
  proofNudges: z.object({ sent: counts, pagesSkipped: z.number().default(0) }),
  pagesSkipped: z.number().default(0),
  switchedOff: z.array(z.string()).default([]),
  complete: z.boolean().default(true),
  skippedFrequencyCapped: z.number().default(0),
})

const failure = (status: number, message: string) => new RouteError(status, 'ADMIN_AUTOMATIONS_PREVIEW_FAILED', message)

function readAnswer(result: CronTriggerResult): z.infer<typeof learnerAnswerSchema> {
  if (!result.ok) {
    if (result.reason === 'not_configured') {
      throw failure(503, 'The console is not connected to the learner site, so it cannot count. Check the hosting settings.')
    }
    if (result.timedOut) {
      throw failure(504, 'The learner site took too long to count. Nothing was sent. Try again in a few minutes.')
    }
    if (result.reason === 'rejected') {
      throw failure(502, `The learner site refused the request (error ${result.status}). Check the alerts and the hosting settings.`)
    }
    throw failure(502, 'The learner site could not be reached. Try again in a few minutes.')
  }

  const body = (result.body ?? {}) as { isGlobalPause?: unknown }
  if (body.isGlobalPause === true) {
    throw failure(409, 'All optional email is paused, so there is nothing to count. Turn the pause off to see the numbers.')
  }
  const answer = learnerAnswerSchema.safeParse(result.body)
  if (!answer.success) {
    throw failure(502, 'The learner site sent an answer this console does not understand. Check that both sites are up to date.')
  }
  return answer.data
}

/**
 * Admin R6 C2 — lifecycle dry run.
 *
 * Asks the learner site's lifecycle job to count, with `dryRun` forced on, so nothing is sent or
 * saved. The lifecycle rules live only there. Without `?force=true` the counts cover learners in
 * their delivery hour right now, which is what the next hourly run would see.
 */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.automations.lifecycle_preview.run',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/automations/lifecycle-preview',
    query: previewQuerySchema,
    // A preview walks every learner page (with force=true, all of them), so a stuck or
    // repeated click must not turn into a load test. Two runs per admin per minute.
    rateLimit: [
      {
        key: ({ actor }) => (actor.kind === 'admin' ? `admin_lifecycle_preview_${actor.userId}` : null),
        limit: 2,
        windowMs: 60 * 1000,
      },
    ],
  },
  async ({ actor, query }) => {
    requireAdmin(actor)
    const force = query.force === 'true'
    const answer = readAnswer(await triggerLearnerCron('lifecycle', { query: { dryRun: true, force } }))

    const pagesSkipped = Math.max(answer.pagesSkipped, answer.proofNudges.pagesSkipped)
    const found = [...Object.values(answer.queuedBySequence), ...Object.values(answer.proofNudges.sent)]
    // Zeros from a run that did not read everyone would look like "nobody", which is not known.
    if ((pagesSkipped > 0 || !answer.complete) && found.every((count) => count === 0)) {
      throw failure(502, 'The learner site could not read all learners, so there are no numbers to show. Try again.')
    }

    return NextResponse.json<AdminLifecyclePreviewResponse>({
      success: true,
      dryRun: true,
      force,
      queuedBySequence: answer.queuedBySequence,
      nudges: answer.proofNudges.sent,
      switchedOff: answer.switchedOff,
      complete: answer.complete,
      skippedFrequencyCapped: answer.skippedFrequencyCapped,
      pagesSkipped,
    })
  }
)
