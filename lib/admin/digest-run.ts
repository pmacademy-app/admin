/**
 * "Run now" for the weekly recap and the daily reminder.
 *
 * The learner site owns both jobs. It works out the real numbers of every person and leaves out
 * people who had nothing to report, who opted out, or for whom it is not the right time yet.
 */
import { RouteError } from '@/lib/api/with-route'
import { EmailAutomationsService } from '@/lib/notifications/automations/service'
import type { RecordAudit } from './comms-route'
import { triggerLearnerCron, type LearnerCronName } from './cron-trigger'
import { pluralize } from './format'
import { assertEmailSwitchedOn } from './template-gate'

const DIGESTS = {
  weekly_recap: {
    name: 'weekly recap',
    job: 'weekly-recap',
    template: 'learning.weekly_recap',
    schedule: 'weeklyRecap',
    counter: 'recapsQueued',
  },
  daily_reminder: {
    name: 'daily reminder',
    job: 'daily-reminder',
    template: 'learning.daily_reminder',
    schedule: 'dailyReminder',
    counter: 'remindersQueued',
  },
} as const satisfies Record<string, { name: string; job: LearnerCronName; [key: string]: string }>

export const DIGEST_TYPES = ['weekly_recap', 'daily_reminder'] as const
export type DigestType = (typeof DIGEST_TYPES)[number]

export interface DigestRun {
  state: 'finished' | 'running'
  /** Null when the learner site did not say. */
  queuedCount: number | null
  message: string
}

/** Below the 60 seconds the route may take. */
const TIMEOUT_MS = 50_000
const WINDOW_NOTE = 'Each person gets it in their own local send window, so people whose window is closed are left for a later run.'

export async function runDigest(type: DigestType, recordAudit: RecordAudit): Promise<DigestRun> {
  const { name, job, template, schedule, counter } = DIGESTS[type]
  await assertEmailSwitchedOn(template)
  if (!(await EmailAutomationsService.getDigestSchedules())[schedule].enabled) {
    throw new RouteError(409, 'SCHEDULE_OFF', `The schedule of the ${name} is switched off. Switch it on, then try again.`)
  }
  await recordAudit({ type })

  const run = await triggerLearnerCron(job, { timeoutMs: TIMEOUT_MS })
  if (!run.ok && run.timedOut) {
    return { state: 'running', queuedCount: null, message: `The ${name} is still running. Check the queue in a few minutes.` }
  }
  if (!run.ok) {
    const message =
      run.reason === 'not_configured'
        ? `The ${name} did not run: the connection to the learner site is not set up.`
        : `The ${name} did not run: the learner site did not accept it. Try again in a few minutes.`
    throw new RouteError(run.reason === 'not_configured' ? 503 : 502, 'RUN_FAILED', message)
  }
  const reported = (run.body as Record<string, unknown> | null)?.[counter]
  const queuedCount = typeof reported === 'number' ? reported : null
  const result = queuedCount === null ? `The ${name} ran.` : `The ${name} ran: ${pluralize(queuedCount, 'email')} queued.`
  return { state: 'finished', queuedCount, message: `${result} ${WINDOW_NOTE}` }
}
