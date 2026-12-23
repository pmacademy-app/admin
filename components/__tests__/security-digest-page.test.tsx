/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SupabaseFake } from '../../lib/__tests__/helpers/supabase-fake'
import { evaluateRules, buildSummary, overallSeverity } from '@/lib/admin/security-digest/rules'
import type { DayData } from '@/lib/admin/security-digest/types'
import type { RunDigestResult } from '@/lib/admin/security-digest/job'
import { all, button, cleanup, click, one, render, type } from './helpers/dom'
import { router } from './helpers/live-navigation'

let fake: SupabaseFake
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => fake }))
const apiPost = vi.fn()
vi.mock('@/lib/api/client', () => ({ apiPost: (...args: unknown[]) => apiPost(...args) }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

async function renderPage(searchParams: { day?: string } = {}) {
  const { default: Page } = await import('../../app/admin/(console)/security/page')
  await render(await Page({ searchParams: Promise.resolve(searchParams) }))
  return document.body
}

function sampleDigest(day: string, overrides: Partial<DayData> = {}) {
  const data: DayData = {
    day,
    timezone: 'Asia/Kolkata',
    events: [
      { day, event_type: 'admin_login_rate_limited', app: 'admin', ip_bucket: '198.51.100.7', subject_hash: 'abcdabcdabcdabcd', subject_hint: 'o***r@example.com', sample_path: null, count: 2, first_seen: null, last_seen: null },
      { day, event_type: 'origin_rejected', app: 'web', ip_bucket: '198.51.100.8', subject_hash: '', subject_hint: null, sample_path: null, count: 25, first_seen: null, last_seen: null },
    ],
    baseline: [],
    audit: [],
    errors: { total: 0, bySeverity: { critical: 0, error: 0, warning: 0 }, byCategory: { auth: 0, webhook: 0 }, newFingerprints: 0, regressions: 0 },
    signups: { count: 3, baselineDaily: [1, 1, 1, 1, 1, 1, 1] },
    missingTables: [],
    dataGaps: [],
    ...overrides,
  }
  const findings = evaluateRules(data)
  return {
    day,
    generated_at: '2026-11-19T19:30:00.000Z',
    severity: overallSeverity(findings),
    summary: buildSummary(data, findings),
    findings,
  }
}

const event = (event_type: string, subject_hash: string, count: number): DayData['events'][number] => ({
  day: '2026-11-19',
  event_type,
  app: 'admin',
  ip_bucket: '198.51.100.7',
  subject_hash,
  subject_hint: null,
  sample_path: null,
  count,
  first_seen: null,
  last_seen: null,
})

describe('/admin/security page', () => {
  beforeEach(() => {
    fake = new SupabaseFake()
    apiPost.mockReset()
    router.push.mockClear()
  })
  afterEach(cleanup)

  it('says what is missing, and offers nothing that cannot work, when the tables do not exist', async () => {
    fake.forceError('security_digests', Object.assign(new Error('relation does not exist'), { code: '42P01' }))
    const page = await renderPage()
    expect(page.textContent).toContain('The security check is not set up in this database yet')
    expect(page.textContent).toContain('20261119000007_security_events.sql')
    expect(all('input, form')).toHaveLength(0)
    expect(page.textContent).not.toContain('Generate now')
  })

  it('shows an error, not an empty page, when the summaries cannot be read', async () => {
    fake.forceError('security_digests', Object.assign(new Error('timeout'), { code: '57014' }))
    await renderPage()
    expect(one('[role="alert"]').textContent).toContain('The security summaries could not be loaded')
  })

  it('shows an empty history when no digest exists yet', async () => {
    const page = await renderPage()
    expect(page.textContent).toContain('No summaries yet')
    expect(button('Generate now').disabled).toBe(false)
  })

  it('renders the latest digest: badge, headline, findings with evidence and next step, totals and history', async () => {
    fake.seed('security_digests', [sampleDigest('2026-11-18'), sampleDigest('2026-11-19')])
    const page = await renderPage()
    expect(one('[data-testid="security-digest-headline"]').textContent).toBe(
      '1 high, 2 low findings: admin login attempts blocked, 25 cross-origin writes refused, 2 rate limit trips'
    )
    expect(page.textContent).toContain('Summary for 19 Nov 2026')
    const attack = one('[data-finding="admin_login_attack"]').textContent
    expect(attack).toContain('198.51.100.7')
    expect(attack).toContain('o***r@example.com')
    expect(attack).toContain('Next: If this was not you or another admin')
    expect(attack).toContain('Admin sign-ins held back by the rate limit')
    const refused = all('tbody tr').find((row) => row.textContent?.includes('Requests refused from another website'))
    expect(refused?.textContent).toContain('25')
    expect(refused?.textContent).toContain('None in the week before')
    // next/link is mocked to render its children, so the history is checked by its entries.
    const history = all('[data-testid="security-digest-history"] li').map((li) => li.textContent)
    expect(history).toEqual(['19 Nov 2026High', '18 Nov 2026High'])
    expect(page.textContent).not.toContain('owner@example.com')
    expect(page.textContent).not.toMatch(/admin_login|origin_rejected/)
  })

  it('opens the requested day from the query string', async () => {
    fake.seed('security_digests', [sampleDigest('2026-11-18'), sampleDigest('2026-11-19')])
    const page = await renderPage({ day: '2026-11-18' })
    expect(page.textContent).toContain('Summary for 18 Nov 2026')
    expect(page.textContent).not.toContain('Summary for 19 Nov 2026')
  })

  it('lists two accounts that share a name without a key clash', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const events = [event('login_failed', 'aaaa', 6), event('login_failed', 'bbbb', 4)]
    fake.seed('security_digests', [sampleDigest('2026-11-19', { events })])
    const page = await renderPage()
    expect(page.textContent?.match(/unknown account/g)?.length).toBeGreaterThanOrEqual(2)
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('says which data is missing, and never shows its counts as zero', async () => {
    const day = sampleDigest('2026-11-19', { events: [], dataGaps: ['system_errors', 'security_event_counts'] })
    fake.seed('security_digests', [day])
    const page = await renderPage()
    expect(page.textContent).toContain('This summary is incomplete')
    expect(page.textContent).toContain('Not read in full: system errors, security events')
    expect(page.textContent).toContain('System errorsNot known')
    expect(page.textContent).toContain('New accounts3')
    expect(page.textContent).toContain('The security events of this day could not be read.')
    expect(one('[data-testid="security-digest-headline"]').textContent).toBe(
      'Nothing unusual in the data that could be read.'
    )
  })
})

describe('Generating a summary', () => {
  const result = (overrides: Partial<Extract<RunDigestResult, { status: 'ok' }>> = {}) => ({
    ok: true,
    data: {
      result: {
        status: 'ok',
        day: '2026-11-19',
        severity: 'high',
        headline: '',
        findings: 2,
        webhook: 'skipped_manual_run',
        notified: 'skipped_manual_run',
        dataGaps: [],
        ...overrides,
      },
    },
  })

  beforeEach(async () => {
    fake = new SupabaseFake()
    fake.seed('security_digests', [sampleDigest('2026-11-19')])
    apiPost.mockReset()
    router.push.mockClear()
    await renderPage()
  })
  afterEach(cleanup)

  it('asks first, replaces the saved day, and says that no alert was sent', async () => {
    apiPost.mockResolvedValue(result())
    await click(button('Generate now'))
    expect(one('[role="alertdialog"], [role="dialog"]').textContent).toContain('It replaces the summary saved for this day.')
    expect(apiPost).not.toHaveBeenCalled()

    await click(button('Generate'))
    expect(apiPost).toHaveBeenCalledWith('/api/admin/security/digest', { day: '2026-11-19', force: false })
    expect(one('[role="status"]').textContent).toBe(
      'Summary for 19 Nov 2026 saved2 findings. No alert was sent. The nightly run still sends its own.'
    )
    expect(router.push).toHaveBeenCalledWith('/admin/security?day=2026-11-19')
  })

  it('sends the alert only when that is ticked, and says when it could not be delivered', async () => {
    apiPost.mockResolvedValue(result({ webhook: 'failed', notified: 'sent' }))
    await click(button('Generate now'))
    await click(one('input[type="checkbox"]'))
    await click(button('Generate'))
    expect(apiPost).toHaveBeenCalledWith('/api/admin/security/digest', { day: '2026-11-19', force: true })
    expect(document.body.textContent).toContain('The alert could not be delivered. Every admin got a notification.')
  })

  it('keeps the result when the summary of another day opens, until the next day is chosen', async () => {
    fake.seed('security_digests', [sampleDigest('2026-11-19'), sampleDigest('2026-11-18')])
    apiPost.mockResolvedValue(result({ day: '2026-11-18', webhook: 'failed' }))
    await type(one('input[type="date"]'), '2026-11-18')
    await click(button('Generate now'))
    await click(button('Generate'))

    await renderPage({ day: '2026-11-18' })
    expect(document.body.textContent).toContain('The alert could not be delivered.')
    expect(one<HTMLInputElement>('input[type="date"]').value).toBe('2026-11-18')

    await renderPage({ day: '2026-11-19' })
    expect(document.body.textContent).not.toContain('The alert could not be delivered.')
    expect(one<HTMLInputElement>('input[type="date"]').value).toBe('2026-11-19')
  })

  it('keeps the question open with the reason when it fails', async () => {
    apiPost.mockResolvedValue({ ok: false, error: { message: 'The summary could not be saved.', status: 503 } })
    await click(button('Generate now'))
    await click(button('Generate'))
    expect(document.body.textContent).toContain('The summary could not be saved.')
    expect(document.body.textContent).not.toContain('2026 saved')
  })

  it('does not run without a day', async () => {
    await type(one('input[type="date"]'), '')
    expect(button('Generate now').disabled).toBe(true)
  })
})
