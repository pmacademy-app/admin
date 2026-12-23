import type { SendingState } from '@/components/admin/communications/AdminCommunicationsOverview'
import { emailHealth, queueHealth, type OpsSignals } from '@/lib/admin/ops-signals'

/** The jobs on the learner site that send email. The others are about reminders and cleaning up. */
const SENDING_JOBS: readonly string[] = ['process-email-queue', 'process-broadcasts']

const AUTOMATIONS = { href: '/admin/communications?tab=automations', label: 'Open Automations' }
const QUEUE = { href: '/admin/communications?tab=queue', label: 'Open the queue' }

/** Answers "is email going out?" with the most serious thing that is known. */
export function describeSending(signals: OpsSignals, isPaused: boolean | null): SendingState {
  const queue = queueHealth(signals)
  const email = emailHealth(signals)
  const numbers = `${email.summary}. Queue: ${queue.summary.toLowerCase()}.`

  if (isPaused) {
    return {
      variant: 'warning',
      title: 'All optional email is paused',
      description: 'Only emails for signing in go out. The rest is dropped when its turn comes, not kept for later.',
      link: AUTOMATIONS,
    }
  }
  const stopped = signals.cronJobs?.find(
    ({ job, state }) => SENDING_JOBS.includes(job) && (state === 'failed' || state === 'stale')
  )
  if (stopped) {
    return {
      variant: 'danger',
      title: 'Email may not be going out',
      description: `The learner site sends the emails, and its job "${stopped.name}" ${
        stopped.state === 'failed' ? 'failed on its last run' : 'has stopped running'
      }. ${numbers}`,
      link: { href: '/admin/system?tab=health', label: 'Open System' },
    }
  }
  if (queue.status === 'degraded') {
    return { variant: 'warning', title: 'Emails are going out late', description: numbers, link: QUEUE }
  }
  if (email.status === 'degraded') {
    return {
      variant: 'warning',
      title: 'Many emails are failing',
      description: numbers,
      link: { href: '/admin/communications?tab=queue&status=failed', label: 'See failed emails' },
    }
  }
  if (isPaused === null || !signals.email || !signals.queue || !signals.cronJobs) {
    return {
      variant: 'warning',
      title: 'It is not clear whether email is going out',
      description: 'Some of the numbers behind this could not be read. Reload the page in a minute.',
    }
  }
  return { variant: 'success', title: 'Email is going out', description: numbers }
}
