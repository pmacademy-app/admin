/**
 * The scheduled jobs that run on the learner site, and how to read their heartbeats.
 *
 * Each job records `system_settings['cron_heartbeat:<job>']` when it finishes. The list and
 * the "stale after twice the interval" rule mirror CRON_JOB_DEFINITIONS and
 * STALE_INTERVAL_MULTIPLIER in the web repo's lib/monitoring/cron-heartbeat.ts, which is the
 * writer. Change both together.
 */

export interface CronJobDefinition {
  job: string
  name: string
  path: string
  /** Scheduled cadence in minutes, or null for a job that only runs by hand. */
  intervalMinutes: number | null
}

export const CRON_JOBS: readonly CronJobDefinition[] = [
  { job: 'process-email-queue', name: 'Process email queue', path: '/api/cron/process-email-queue', intervalMinutes: 5 },
  { job: 'process-broadcasts', name: 'Process broadcasts', path: '/api/cron/process-broadcasts', intervalMinutes: 5 },
  { job: 'daily-reminder', name: 'Daily reminder', path: '/api/cron/daily-reminder', intervalMinutes: 60 },
  { job: 'weekly-recap', name: 'Weekly recap', path: '/api/cron/weekly-recap', intervalMinutes: 60 },
  { job: 'lifecycle', name: 'Lifecycle sequences', path: '/api/cron/lifecycle', intervalMinutes: 60 },
  { job: 'cleanup', name: 'Cleanup', path: '/api/cron/cleanup', intervalMinutes: 24 * 60 },
  { job: 'retry-failed', name: 'Retry failed emails', path: '/api/cron/retry-failed', intervalMinutes: null },
]

export const CRON_HEARTBEAT_PREFIX = 'cron_heartbeat:'

const STALE_INTERVAL_MULTIPLIER = 2
/** Ordinary scheduler lag on a five-minute job is not an incident. */
const MIN_STALE_MINUTES = 30

/**
 * - `ok`: the last run succeeded inside the expected window
 * - `failed`: the last run reported an error
 * - `stale`: no successful run for more than twice the interval (at least 30 minutes)
 * - `never`: no heartbeat has been recorded
 * - `manual`: not scheduled, so silence is normal
 */
export type CronJobState = 'ok' | 'failed' | 'stale' | 'never' | 'manual'

export interface CronJobHealth extends CronJobDefinition {
  state: CronJobState
  lastRunAt: string | null
  lastSuccessAt: string | null
  /** How long the last run took, or null when it was not recorded. */
  lastDurationMs: number | null
  error: string | null
}

export interface HeartbeatRow {
  key: string
  value: unknown
}

const asIso = (value: unknown): string | null =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
const asDuration = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

/** Joins the job list with the heartbeat rows read from system_settings. */
export function resolveCronHealth(rows: readonly HeartbeatRow[], now: Date = new Date()): CronJobHealth[] {
  const byJob = new Map(rows.map((row) => [row.key.replace(CRON_HEARTBEAT_PREFIX, ''), row.value]))

  return CRON_JOBS.map((definition) => {
    const raw = byJob.get(definition.job)
    const beat = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
    const lastRunAt = asIso(beat?.last_run_at)
    const lastSuccessAt = asIso(beat?.last_success_at)
    const lastDurationMs = asDuration(beat?.last_duration_ms)
    const failed = beat !== null && beat.status !== 'healthy'
    const error = failed ? (typeof beat?.error === 'string' && beat.error ? beat.error : 'The last run failed') : null

    let state: CronJobState
    if (definition.intervalMinutes === null) state = 'manual'
    else if (!beat) state = 'never'
    else if (failed) state = 'failed'
    else {
      const limitMinutes = Math.max(MIN_STALE_MINUTES, definition.intervalMinutes * STALE_INTERVAL_MULTIPLIER)
      const ageMinutes = lastSuccessAt ? (now.getTime() - Date.parse(lastSuccessAt)) / 60_000 : Infinity
      state = ageMinutes > limitMinutes ? 'stale' : 'ok'
    }
    return { ...definition, state, lastRunAt, lastSuccessAt, lastDurationMs, error }
  })
}
