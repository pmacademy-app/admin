/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, one, render } from './helpers/dom'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams('tab=page-views&group=month'),
  usePathname: () => '/admin/analytics',
}))
vi.mock('@/components/admin/ui/charts-lazy', () => ({ TimeSeriesChartLazy: () => null }))

import { AnalyticsClicksTab } from '@/components/admin/analytics/AnalyticsClicksTab'
import { AnalyticsJourneyTab } from '@/components/admin/analytics/AnalyticsJourneyTab'
import { AnalyticsPageViewsTab } from '@/components/admin/analytics/AnalyticsPageViewsTab'

afterEach(cleanup)

const text = () => document.body.textContent ?? ''
const range = { from: '2026-12-01', to: '2026-12-27', today: '2026-12-27' }

describe('traffic tabs', () => {
  it('shows page views grouped as the address asks, with visits not recorded before 26 Dec', async () => {
    await render(
      <AnalyticsPageViewsTab
        traffic={{
          ...range,
          to: '2026-12-25',
          pageViews: {
            firstDay: '2026-12-01',
            rows: [{ view_date: '2026-12-02', path: '/blog/a', source: 'google_analytics', views: 8, landings: 0 }],
          },
        }}
      />
    )
    expect(one('table[aria-label="Views by month"]').textContent).toContain('Dec 2026 (part of a month)')
    expect(text()).toContain('8 views. Visits started: Not recorded.')
    expect(text()).toContain('come from Google Analytics')
    expect(one('table[aria-label="Views by page"]').textContent).toContain('/blog/a8100%Not recorded')
  })

  it('gives no change figure from Google months to our own', async () => {
    await render(
      <AnalyticsPageViewsTab
        traffic={{
          from: '2026-11-01', to: '2027-02-28', today: '2027-03-05',
          pageViews: {
            firstDay: '2026-08-12',
            rows: ['2026-11-02', '2026-12-02', '2027-01-02', '2027-02-02'].map((view_date, index) => ({
              view_date, path: '/', source: index < 2 ? 'google_analytics' : 'direct', views: [10, 20, 100, 150][index], landings: 0,
            })),
          },
        }}
      />
    )
    const months = one('table[aria-label="Views by month"]').textContent
    expect(months).toContain('Feb 2027150+50%')
    expect(months).toContain('Jan 2027100-')
    expect(months).toContain('Dec 202620-')
  })

  it('shows the journey stages and leaves uncomparable ones without a percentage', async () => {
    await render(
      <AnalyticsJourneyTab
        traffic={{
          ...range,
          journey: {
            firstViewDay: '2026-08-12',
            views: [{ date: '2026-12-26', landings: 5, signupViews: 40 }],
            days: [
              {
                date: '2026-12-02', signedUp: 20, onboarded: 10, opened: 9, finished: 3, skippedAt: {},
                tour: { finished: 0, skipped: 0, opened: 0, notOpened: 0, notRecorded: 20 },
              },
            ],
          },
        }}
      />
    )
    expect(one('ol[aria-label="Journey"]').textContent).toContain('1. Visits started5 (from 26 Dec only)2. Opened the sign-up page403.')
    expect(text()).toContain('The biggest drop is from "opened a first lesson" to "finished a first lesson"')
  })

  it('says not collected yet while there is no clicks table', async () => {
    await render(<AnalyticsClicksTab traffic={{ ...range, clicks: 'missing' }} />)
    expect(text()).toContain('Not collected yet')
  })
})
