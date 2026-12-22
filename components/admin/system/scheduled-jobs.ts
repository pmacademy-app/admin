import type { AdminTone } from '@/components/admin/ui/tones'
import type { CronJobHealth, CronJobState } from '@/lib/admin/cron-jobs'

/** What a run by hand does, for the confirmation. A job that is not here gets no button. */
export const RUN_NOW_EFFECT: Readonly<Record<string, string>> = {
  'process-email-queue': 'Sends the emails that are waiting in the queue to learners now.',
  'process-broadcasts': 'Sends every broadcast whose scheduled time has passed.',
  'daily-reminder': 'Queues the daily reminder email for every learner who is due one now.',
  'weekly-recap': 'Queues the weekly recap email for every learner who is due one now.',
  lifecycle: 'Queues the follow-up emails that are due, for learners who never started or lost a streak.',
  cleanup: 'Counts the old records the daily cleanup would delete. A run from here never deletes anything.',
  'retry-failed': 'Goes through the email queue again. The queue already does this by itself every 5 minutes.',
}

export const JOB_STATES: Record<CronJobState, { label: string; tone: AdminTone }> = {
  ok: { label: 'On time', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  stale: { label: 'Late', tone: 'warning' },
  never: { label: 'No run recorded', tone: 'warning' },
  manual: { label: 'Runs by hand', tone: 'neutral' },
}

export function howOften({ intervalMinutes }: Pick<CronJobHealth, 'intervalMinutes'>): string {
  if (intervalMinutes === null) return 'Only by hand'
  if (intervalMinutes === 60) return 'Every hour'
  if (intervalMinutes === 24 * 60) return 'Every day'
  return `Every ${intervalMinutes} minutes`
}
