import { NextResponse } from 'next/server'

import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { isLearnerCronName, triggerLearnerCron, type CronTriggerResult } from '@/lib/admin/cron-trigger'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

type JobAnswer = Record<string, unknown>

/** The jobs answer 200 without doing anything while they are switched off or email is paused. */
const wasSkipped = (answer: JobAnswer) =>
  answer.isGlobalPause === true || answer.isEnabled === false || answer.scheduleEnabled === false

function describeFailure(result: CronTriggerResult): RouteError {
  if (!result.ok && result.reason === 'not_configured') {
    return new RouteError(
      503,
      'CRON_NOT_CONFIGURED',
      'The console is not connected to the learner site, so it cannot run jobs. Check the hosting settings.'
    )
  }
  if (!result.ok && result.timedOut) {
    return new RouteError(
      504,
      'CRON_STILL_RUNNING',
      'The job started but is taking longer than a minute. Check its last run in a few minutes before you run it again.'
    )
  }
  return new RouteError(
    502,
    'CRON_RUN_FAILED',
    'The job did not finish on the learner site. Check the alerts for the reason, then try again.'
  )
}

/**
 * POST /api/admin/system/cron/[name]
 *
 * Runs one learner cron job now (admin split). The admin app does not host /api/cron/*; it calls
 * the learner site server to server with the CRON_SECRET bearer, so the secret stays on the server.
 *
 * `dryRun` is true when the job only counted what it would change. A cleanup started here always
 * is one (see `cronRequestBody`): only the scheduled cleanup deletes.
 */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.system.cron.run.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/system/cron/[name]',
    rateLimit: sendLimit('cron_run', 6),
  },
  async ({ actor, params }) => {
    const admin = requireAdmin(actor)
    const name = params.name
    if (!isLearnerCronName(name)) {
      throw new RouteError(400, 'VALIDATION', 'There is no job with that name. Refresh the page.')
    }

    await auditFirst(admin, 'cron_run_now', 'cron', name)({})
    const result = await triggerLearnerCron(name)
    const answer = (result.ok && result.body && typeof result.body === 'object' ? result.body : {}) as JobAnswer

    if (!result.ok || answer.success === false) {
      await logAdminAction(admin.userId, admin.email, 'cron_run_failed', 'cron', name, {
        status: result.status ?? null,
        reason: result.ok ? 'reported_failure' : result.timedOut ? 'timed_out' : result.reason,
      })
      throw describeFailure(result)
    }

    const dryRun = answer.dryRun === true
    const message = dryRun
      ? 'This was a test run. Nothing was deleted.'
      : wasSkipped(answer)
        ? 'The job is switched off or all email is paused, so nothing was sent.'
        : 'The job finished.'
    return NextResponse.json({ success: true, job: name, status: result.status, dryRun, message, result: result.body })
  }
)
