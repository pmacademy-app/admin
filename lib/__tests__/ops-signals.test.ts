import { describe, it, expect } from 'vitest'

import { CRON_JOBS, resolveCronHealth } from '@/lib/admin/cron-jobs'
import {
  UNREACHABLE_SIGNALS,
  buildAttentionItems,
  buildNavBadges,
  emailHealth,
  isMissingTableError,
  overallHealth,
  queueHealth,
  schedulerHealth,
  type OpsSignals,
} from '@/lib/admin/ops-signals'

const NOW = new Date('2026-12-23T02:00:00Z')
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000).toISOString()
const beat = (job: string, status: 'healthy' | 'failed', lastSuccess: number, extra = {}) => ({
  key: `cron_heartbeat:${job}`,
  value: { job, status, last_run_at: minutesAgo(1), last_success_at: minutesAgo(lastSuccess), ...extra },
})
const allHealthy = CRON_JOBS.map((j) => beat(j.job, 'healthy', 1))

const signals = (patch: Partial<OpsSignals> = {}): OpsSignals => ({
  checkedAt: NOW.toISOString(),
  databaseReachable: true,
  databaseLatencyMs: 40,
  attention: {
    contactMessages: 0,
    failedEmails: 0,
    pendingCapstones: 0,
    pendingTestimonials: 0,
    newFeedback: 0,
    fellowRequests: 0,
    newBuilders: 0,
    systemAlerts: 0,
  },
  alerts: [],
  email: { failed24h: 0, delivered24h: 100 },
  queue: { pending: 0, retrying: 0, processing: 0, overdue: 0 },
  notificationEvents24h: 10,
  cronJobs: resolveCronHealth(allHealthy, NOW),
  buildersAvailable: true,
  partial: false,
  ...patch,
})

describe('cron heartbeats', () => {
  const stateOf = (rows: Parameters<typeof resolveCronHealth>[0], job: string) =>
    resolveCronHealth(rows, NOW).find((j) => j.job === job)?.state

  it('accepts ordinary lag and flags a job that stopped', () => {
    expect(stateOf([beat('process-email-queue', 'healthy', 25)], 'process-email-queue')).toBe('ok')
    expect(stateOf([beat('process-email-queue', 'healthy', 31)], 'process-email-queue')).toBe('stale')
    expect(stateOf([beat('daily-reminder', 'healthy', 119)], 'daily-reminder')).toBe('ok')
    expect(stateOf([beat('daily-reminder', 'healthy', 121)], 'daily-reminder')).toBe('stale')
  })

  it('separates failed, never run and manual', () => {
    const rows = [beat('cleanup', 'failed', 60, { error: 'timeout' })]
    const cleanup = resolveCronHealth(rows, NOW).find((j) => j.job === 'cleanup')
    expect(cleanup).toMatchObject({ state: 'failed', error: 'timeout' })
    expect(stateOf(rows, 'lifecycle')).toBe('never')
    expect(stateOf(rows, 'retry-failed')).toBe('manual')
  })

  it('knows how long the last run took, and never guesses it', () => {
    const tookOf = (extra: object) =>
      resolveCronHealth([beat('cleanup', 'healthy', 1, extra)], NOW).find((j) => j.job === 'cleanup')?.lastDurationMs
    expect(tookOf({ last_duration_ms: 4200 })).toBe(4200)
    expect(tookOf({ last_duration_ms: 0 })).toBe(0)
    expect(tookOf({})).toBeNull()
    expect(tookOf({ last_duration_ms: '4200' })).toBeNull()
    expect(tookOf({ last_duration_ms: -5 })).toBeNull()
    expect(resolveCronHealth([], NOW).every((j) => j.lastDurationMs === null)).toBe(true)
  })

  it('treats an unreadable heartbeat as never run', () => {
    expect(stateOf([{ key: 'cron_heartbeat:cleanup', value: 'oops' }], 'cleanup')).toBe('never')
  })
})

describe('health rules', () => {
  it('a queue with work in it is healthy; an overdue email is not', () => {
    expect(queueHealth(signals({ queue: { pending: 40, retrying: 2, processing: 5, overdue: 0 } })).status).toBe('healthy')
    expect(queueHealth(signals({ queue: { pending: 1, retrying: 0, processing: 0, overdue: 1 } })).status).toBe('degraded')
  })

  it('one old or isolated failure does not mark email degraded', () => {
    expect(emailHealth(signals({ email: { failed24h: 1, delivered24h: 3 } })).status).toBe('healthy')
    expect(emailHealth(signals({ email: { failed24h: 2, delivered24h: 8 } })).status).toBe('degraded')
    expect(emailHealth(signals({ email: { failed24h: 5, delivered24h: 1000 } })).status).toBe('degraded')
  })

  it('names the one job that broke', () => {
    const rows = [...allHealthy.filter((r) => !r.key.endsWith('cleanup')), beat('cleanup', 'failed', 1)]
    expect(schedulerHealth(signals({ cronJobs: resolveCronHealth(rows, NOW) }))).toEqual({
      status: 'degraded',
      summary: 'Cleanup failed on its last run',
    })
  })

  it('never reports healthy for a signal it could not read', () => {
    expect(overallHealth(signals())).toBe('healthy')
    expect(overallHealth(signals({ queue: null, partial: true }))).toBe('unknown')
    expect(overallHealth(signals({ partial: true }))).toBe('unknown')
    expect(overallHealth(UNREACHABLE_SIGNALS(NOW.toISOString()))).toBe('down')
  })
})

describe('attention', () => {
  const counted = signals({
    attention: { ...signals().attention, systemAlerts: 3, contactMessages: 2, failedEmails: 1, pendingCapstones: null },
    partial: true,
  })

  it('uses the same numbers for the bell and the sidebar', () => {
    const total = buildAttentionItems(counted).reduce((sum, item) => sum + (item.count ?? 0), 0)
    const badges = Object.values(buildNavBadges(counted)).reduce((sum, n) => sum + n, 0)
    expect(total).toBe(6)
    expect(badges).toBe(6)
  })

  it('leaves out a count it could not read rather than showing zero', () => {
    expect(buildAttentionItems(counted).map((i) => i.id)).not.toContain('pending-capstones')
  })
})

describe('missing table detection', () => {
  it('recognises both the Postgres and the PostgREST error', () => {
    expect(isMissingTableError({ code: '42P01', message: 'x' })).toBe(true)
    expect(isMissingTableError({ code: 'PGRST205', message: 'x' })).toBe(true)
    expect(isMissingTableError({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isMissingTableError(null)).toBe(false)
  })
})
