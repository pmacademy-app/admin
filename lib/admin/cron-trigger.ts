/**
 * Server-side trigger for the learner site's scheduled jobs (admin split).
 *
 * The cron routes live on the learner site and no longer accept the admin session cookie, so
 * the console calls them server to server: `POST ${LEARNER_SITE_URL}/api/cron/<name>` with
 * `Authorization: Bearer ${CRON_SECRET}`. The secret never reaches the browser.
 */

/** The learner cron jobs an admin may run on demand. */
export const LEARNER_CRON_JOBS = [
  { name: 'process-email-queue', label: 'Process Email Queue' },
  { name: 'retry-failed', label: 'Retry Failed Emails' },
  { name: 'daily-reminder', label: 'Daily Reminder' },
  { name: 'weekly-recap', label: 'Weekly Recap' },
  { name: 'cleanup', label: 'Cleanup' },
  { name: 'lifecycle', label: 'Lifecycle Emails' },
  { name: 'process-broadcasts', label: 'Process Broadcasts' },
] as const

export type LearnerCronName = (typeof LEARNER_CRON_JOBS)[number]['name']

export const LEARNER_CRON_NAMES: readonly LearnerCronName[] = LEARNER_CRON_JOBS.map((j) => j.name)

/** Generous: a queue run can take a while, but an admin request must not hang forever. */
export const CRON_TRIGGER_TIMEOUT_MS = 55_000

export function isLearnerCronName(value: unknown): value is LearnerCronName {
  return typeof value === 'string' && (LEARNER_CRON_NAMES as readonly string[]).includes(value)
}

/** The learner URL of a cron job, or null when LEARNER_SITE_URL is missing or invalid. */
export function learnerCronUrl(name: LearnerCronName): string | null {
  const raw = process.env.LEARNER_SITE_URL?.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return `${url.origin}/api/cron/${name}`
  } catch {
    return null
  }
}

export type CronTriggerResult =
  | { ok: true; status: number; body: unknown }
  | {
      ok: false
      reason: 'not_configured' | 'unknown_job' | 'request_failed' | 'rejected'
      status?: number
      body?: unknown
      /** The job was reached but did not answer in time, so it may still be running. */
      timedOut?: true
    }

/**
 * The JSON body sent to each job. The learner cleanup route deletes rows when called with no
 * body and RETENTION_DELETE_ENABLED=true; an admin "run now" must be a dry run unless the
 * caller explicitly opts into deleting.
 */
export function cronRequestBody(name: LearnerCronName, options: { deleteRows?: boolean } = {}): string {
  if (name === 'cleanup') return JSON.stringify({ dryRun: options.deleteRows !== true })
  return '{}'
}

/** Query a job accepts. `dryRun` cannot be false or left out, so asking for a query never asks for a real run. */
export type LearnerCronQuery = { dryRun: true; force?: boolean }

export async function triggerLearnerCron(
  name: string,
  options: { deleteRows?: boolean; timeoutMs?: number; query?: LearnerCronQuery } = {}
): Promise<CronTriggerResult> {
  if (!isLearnerCronName(name)) return { ok: false, reason: 'unknown_job' }
  const url = learnerCronUrl(name)
  const secret = process.env.CRON_SECRET?.trim()
  if (!url || !secret) return { ok: false, reason: 'not_configured' }

  let res: Response
  try {
    const query = options.query
      ? `?${new URLSearchParams({ dryRun: 'true', ...(options.query.force ? { force: 'true' } : {}) })}`
      : ''
    res = await fetch(`${url}${query}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: cronRequestBody(name, options),
      cache: 'no-store',
      signal: AbortSignal.timeout(options.timeoutMs ?? CRON_TRIGGER_TIMEOUT_MS),
    })
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError'
    return { ok: false, reason: 'request_failed', ...(timedOut ? { timedOut } : {}) }
  }

  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok) return { ok: false, reason: 'rejected', status: res.status, body }
  return { ok: true, status: res.status, body }
}

/** How long a send waits for the learner site before answering the admin. */
const EMAIL_QUEUE_TIMEOUT_MS = 20_000

export type EmailQueueRun =
  | { state: 'finished'; delivered: number | null; failed: number | null }
  | { state: 'running' }
  | { state: 'not_started' }

/**
 * Asks the learner site to send what is in the email queue. Never throws: the emails are
 * already queued, and the learner site also runs the queue on its own every few minutes.
 */
export async function runEmailQueue(timeoutMs = EMAIL_QUEUE_TIMEOUT_MS): Promise<EmailQueueRun> {
  const run = await triggerLearnerCron('process-email-queue', { timeoutMs })
  if (!run.ok) return { state: run.timedOut ? 'running' : 'not_started' }
  const { result } = (run.body ?? {}) as { result?: { delivered?: unknown; failed?: unknown } }
  const count = (value: unknown) => (typeof value === 'number' ? value : null)
  return { state: 'finished', delivered: count(result?.delivered), failed: count(result?.failed) }
}

/** What to tell the admin about emails that were queued just now. Never claims they were sent. */
export function emailQueueNotice(run: EmailQueueRun): string {
  if (run.state === 'not_started') return 'Sending did not start right away. Queued emails go out with the next run, usually within 5 minutes.'
  if (run.state === 'running') return 'Sending has started and is still running. Check the queue in a few minutes.'
  return 'Sending has started. Check the queue for the result.'
}
