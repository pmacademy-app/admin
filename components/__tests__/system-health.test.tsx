/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminSystemHealthWorkspace } from '@/components/admin/system/AdminSystemHealthWorkspace'
import type { CronJobHealth } from '@/lib/admin/cron-jobs'
import type {
  AdminAuthHealthTelemetry,
  AdminSystemHealthOverview,
  AdminSystemServiceDetail,
  AdminSystemServiceStatus,
} from '@/lib/admin/types'
import { all, button, cleanup, click, deferred, one, render, wait } from './helpers/dom'

vi.mock('next/navigation', () => import('./helpers/live-navigation'))

const NOW = '2026-12-23T10:00:00.000Z'

const job = (id: string, overrides: Partial<CronJobHealth> = {}): CronJobHealth =>
  ({
    job: id,
    name: `Job ${id}`,
    path: `/api/cron/${id}`,
    intervalMinutes: 5,
    state: 'ok',
    lastRunAt: NOW,
    lastSuccessAt: NOW,
    lastDurationMs: 4200,
    error: null,
    ...overrides,
  }) as CronJobHealth

const service = (overrides: Partial<AdminSystemServiceStatus> = {}): AdminSystemServiceStatus =>
  ({
    id: 'database',
    label: 'Database',
    status: 'healthy',
    summary: 'Answering',
    detail: '12 ms',
    lastChecked: NOW,
    ...overrides,
  }) as AdminSystemServiceStatus

const overview = (overrides: Partial<AdminSystemHealthOverview> = {}): AdminSystemHealthOverview => ({
  overallStatus: 'healthy',
  environment: 'test',
  nextVersion: '16',
  lastCheckedAt: NOW,
  databaseLatencyMs: 12,
  services: [service()],
  cronJobs: [job('process-email-queue')],
  integrations: [],
  ...overrides,
})

const auth: AdminAuthHealthTelemetry = {
  status: 'healthy',
  failures24h: 2,
  failures7d: 9,
  providerFailures24h: 0,
  networkFailures24h: 0,
  isSpikeDetected: false,
  topCategories: [],
} as unknown as AdminAuthHealthTelemetry

const show = (
  data: Partial<AdminSystemHealthOverview> = {},
  more: { details?: Record<string, AdminSystemServiceDetail>; auth?: AdminAuthHealthTelemetry } = {}
) =>
  render(
    <AdminSystemHealthWorkspace
      overview={overview(data)}
      serviceDetails={more.details ?? {}}
      authHealth={more.auth ?? auth}
    />
  )

/** Runs the only job on screen and returns what the page says about it. */
async function runJob(answer: { status: number; body: Record<string, unknown> }) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    const isJob = url.includes('/system/cron/')
    return new Response(JSON.stringify(isJob ? answer.body : { success: true }), {
      status: isJob ? answer.status : 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  await show()
  await click(button('Run now: Job process-email-queue'))
  expect(calls).toHaveLength(0)
  await click(button('Run now'))
  await wait()
  expect(calls[0]).toBe('/api/admin/system/cron/process-email-queue')
  return one('[role="alert"], [role="status"]')
}

const text = () => document.body.textContent ?? ''

beforeEach(() => window.history.replaceState(null, '', '/admin/system'))
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
})

describe('System health', () => {
  it('says why the status is what it is, worst first', async () => {
    await show({
      overallStatus: 'degraded',
      services: [
        service(),
        service({ id: 'email', label: 'Email', status: 'unknown', summary: 'Could not be checked' }),
        service({ id: 'queue', label: 'Queue', status: 'degraded', summary: '4 emails failed' }),
      ],
    })
    expect(one('[role="heading"][aria-level="2"]').textContent).toBe('Needs a look')
    expect(text()).toContain('Queue: 4 emails failed. Email: Could not be checked.')
  })

  it('lists how often each job runs, when it last worked and its error, and offers a run only where one exists', async () => {
    await show({
      cronJobs: [
        job('process-email-queue', { state: 'failed', error: 'Provider said no' }),
        job('something-new', { intervalMinutes: 1440, state: 'never', lastRunAt: null, lastSuccessAt: null }),
      ],
    })
    const [failed, never] = all('tbody tr').map((row) => row.textContent ?? '')
    expect(failed).toContain('Every 5 minutes')
    expect(failed).toContain('Failed')
    expect(failed).toContain('Provider said no')
    expect(failed).toContain('Run now')
    expect(never).toContain('Every day')
    expect(never).toContain('No run recorded')
    expect(never).not.toContain('Run now')
  })

  it.each([
    [0, 'Under 1 s'],
    [999, 'Under 1 s'],
    [4200, '4 s'],
    [59_600, '1 min'],
    [125_000, '2 min 5 s'],
    [null, '-'],
  ])('shows that a run of %s ms took %s', async (lastDurationMs, took) => {
    await show({ cronJobs: [job('process-email-queue', { lastDurationMs })] })
    const column = all('thead th').findIndex((header) => header.textContent === 'Took')
    expect(all('tbody tr')[0].children[column].textContent).toBe(took)
  })

  it('does not show unreadable job history as no jobs', async () => {
    await show({ cronJobs: [] })
    expect(text()).toContain('The job history could not be read')
  })

  it('shows sign-in failures as unknown when they could not be counted', async () => {
    await show({}, { auth: { ...auth, status: 'unknown', failures24h: 0 } })
    expect(text()).toContain('Sign-in failures could not be counted')
    expect(text()).not.toContain('Failed, last 24 hours')
  })

  it('says a service is configured, not that it works, when nothing was checked', async () => {
    await show({
      integrations: [
        { id: 'resend', name: 'Resend', description: 'Email', configured: true, monitored: false, healthy: true },
        { id: 'brevo', name: 'Brevo', description: 'Email', configured: false, monitored: false, healthy: false },
      ] as unknown as AdminSystemHealthOverview['integrations'],
    })
    const [resend, brevo] = all('li')
      .map((item) => item.textContent ?? '')
      .filter((item) => /^(Resend|Brevo)/.test(item))
    expect(resend).toMatch(/Configured$/)
    expect(brevo).toMatch(/Not configured$/)
    expect(text()).not.toMatch(/telemetry/i)
  })

  it('says when the errors of a service could not be read', async () => {
    const detail = { ...service(), metrics: [], recentErrors: [], recentErrorsFailed: true }
    await show({}, { details: { database: detail as unknown as AdminSystemServiceDetail } })
    await click(all('button').find((el) => el.textContent?.startsWith('Database'))!)
    expect(one('[role="dialog"]').textContent).toContain('Recent errors could not be read')
    expect(one('[role="dialog"]').textContent).not.toContain('No errors on record')
  })

  it('says nothing about errors for a service whose errors nobody looked up', async () => {
    const detail = { ...service(), metrics: [], note: 'Errors are not listed.' }
    await show({}, { details: { database: detail as AdminSystemServiceDetail } })
    await click(all('button').find((el) => el.textContent?.startsWith('Database'))!)
    expect(one('[role="dialog"]').textContent).toContain('Errors are not listed.')
    expect(one('[role="dialog"]').textContent).not.toMatch(/No errors|Newest errors/)
  })
})

describe('Run now', () => {
  it('confirms what a run does, then reports that it finished', async () => {
    const result = await runJob({ status: 200, body: { success: true, dryRun: false, message: 'The job finished.' } })
    expect(result.textContent).toContain('The job finished.')
    expect(result.getAttribute('role')).toBe('status')
  })

  it.each([
    [502, 'The learner site refused the run.', 'text-admin-danger'],
    [503, 'Runs from here are not set up.', 'text-admin-danger'],
    [504, 'The job is taking longer than a minute and may still finish.', 'text-admin-warning'],
  ])('shows a %i answer as what it is', async (status, error, tone) => {
    const result = await runJob({ status, body: { success: false, error, code: 'CRON' } })
    expect(result.getAttribute('role')).toBe('alert')
    expect(result.textContent).toContain(error)
    expect(result.querySelector('svg')?.getAttribute('class')).toContain(tone)
  })

  it('keeps the result of each job when several run at once', async () => {
    const answers = { 'process-email-queue': deferred<Response>(), 'process-broadcasts': deferred<Response>() }
    const answer = (status: number, body: object) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    vi.stubGlobal('fetch', (url: string) => {
      const name = url.split('/system/cron/')[1] as keyof typeof answers
      return name ? answers[name].promise : Promise.resolve(answer(200, { success: true }))
    })
    const results = () => all('[role="alert"]').concat(all('[role="status"]')).map((el) => el.textContent)
    const run = async (id: string) => {
      await click(button(`Run now: Job ${id}`))
      await click(button('Run now'))
    }

    await show({ cronJobs: [job('process-email-queue'), job('process-broadcasts')] })
    await run('process-email-queue')
    await run('process-broadcasts')
    answers['process-email-queue'].resolve(answer(502, { success: false, error: 'The learner site refused the run.', code: 'CRON' }))
    await wait()
    answers['process-broadcasts'].resolve(answer(200, { success: true, dryRun: false, message: 'The job finished.' }))
    await wait()
    expect(results()).toEqual(['Job process-email-queueThe learner site refused the run.', 'Job process-broadcastsThe job finished.'])

    // Running one again takes away its own old result and leaves the other.
    answers['process-email-queue'] = deferred<Response>()
    await run('process-email-queue')
    expect(results()).toEqual(['Job process-broadcastsThe job finished.', expect.stringContaining('Running.')])
  })

  it('does not call a dry run finished', async () => {
    const result = await runJob({
      status: 200,
      body: { success: true, dryRun: true, message: 'Counted 12 old records. Nothing was deleted.' },
    })
    expect(result.textContent).toContain('Nothing was deleted.')
    expect(result.querySelector('svg')?.getAttribute('class')).toContain('text-admin-info')
  })
})
