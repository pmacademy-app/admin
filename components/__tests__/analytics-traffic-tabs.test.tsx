/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, press, render, type } from './helpers/dom'

const downloadCsv = vi.hoisted(() => vi.fn())
vi.mock('@/components/admin/analytics/key-numbers-csv', () => ({ downloadCsv }))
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
const click_ = (click_date: string, path: string, target: string) => ({ click_date, path, target, kind: 'button', clicks: 1 })
const view = (view_date: string, source: string) => ({ view_date, path: '/', source, views: 2, landings: 0 })

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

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

  it('falls back to all pages when the chosen page has no rows in the new range', async () => {
    const clicks = (rows: ReturnType<typeof click_>[]) => (
      <AnalyticsClicksTab traffic={{ ...range, clicks: { firstDay: '2026-12-01', rows } }} />
    )
    await render(clicks([click_('2026-12-02', '/a', 'One'), click_('2026-12-02', '/b', 'Two')]))
    await choose(one<HTMLSelectElement>('select[aria-label="Page"]'), '/a')
    expect(text()).toContain('1 click.')
    await render(clicks([click_('2026-12-03', '/b', 'Two')]))
    expect(one<HTMLSelectElement>('select[aria-label="Page"]').value).toBe('')
    expect(text()).toContain('1 click.')
    expect(text()).not.toContain('Where people go next')
    await click(button('Download CSV'))
    expect(downloadCsv.mock.lastCall?.[1]).toHaveLength(2)
  })

  it('shows no totals when a range holds too many click rows', async () => {
    await render(<AnalyticsClicksTab traffic={{ ...range, clicks: { firstDay: '2026-12-01', rows: [], tooMany: true } }} />)
    expect(text()).toContain('This range holds too many click rows to add up. Choose a shorter range.')
    expect(text()).not.toContain('0 clicks')
    expect(all('table')).toHaveLength(0)
  })

  it('says in the file and in the period table who counted each row', async () => {
    await render(
      <AnalyticsPageViewsTab
        traffic={{
          ...range,
          pageViews: { firstDay: '2026-12-01', rows: [view('2026-12-02', 'google_analytics'), view('2026-12-26', 'direct')] },
        }}
      />
    )
    await click(button('Download CSV'))
    const [head, ...rows] = downloadCsv.mock.lastCall?.[1] as string[][]
    expect(head.at(-1)).toBe('Counted by')
    expect(rows.map((row) => row.at(-1))).toEqual(['Google Analytics, only visitors who accepted cookies', 'Prodily'])
    expect(one('table[aria-label="Views by month"]').textContent).toContain('Google Analytics and Prodily')
  })

  it('says not collected for a range that ends before the first day of data', async () => {
    const empty = { firstDay: '2026-12-27', rows: [] }
    await render(<AnalyticsClicksTab traffic={{ ...range, to: '2026-12-20', clicks: empty }} />)
    expect(text()).toContain('Not collected before 27 Dec 2026')
    await render(<AnalyticsPageViewsTab traffic={{ ...range, to: '2026-12-20', pageViews: empty }} />)
    expect(text()).toContain('Not collected before 27 Dec 2026')
  })

  it('notes a page views range that starts before the first day of data', async () => {
    await render(<AnalyticsPageViewsTab traffic={{ ...range, pageViews: { firstDay: '2026-12-10', rows: [] } }} />)
    expect(text()).toContain('Page views were not collected before 10 Dec 2026.')
  })

  it('goes back to the first page of a table when the search changes', async () => {
    const rows = Array.from({ length: 60 }, (_, index) => click_('2026-12-02', '/a', `Button ${String(index).padStart(2, '0')}`))
    await render(<AnalyticsClicksTab traffic={{ ...range, clicks: { firstDay: '2026-12-01', rows } }} />)
    const table = () => one('table[aria-label="Most clicked"]').textContent
    await click(one<HTMLButtonElement>('[aria-label="Next page"]'))
    expect(table()).not.toContain('Button 00')
    const search = one<HTMLInputElement>('input[type="search"]')
    await type(search, 'Button')
    await press(search, 'Enter')
    expect(table()).toContain('Button 00')
  })

  it('titles each page views table', async () => {
    await render(<AnalyticsPageViewsTab traffic={{ ...range, pageViews: { firstDay: '2026-12-01', rows: [] } }} />)
    expect(all('h3').map((heading) => heading.textContent)).toEqual([
      'Views by month',
      'Views by page',
      'Views by group',
      'Where visitors came from',
    ])
  })
})
