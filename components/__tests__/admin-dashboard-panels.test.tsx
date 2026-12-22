/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { all, cleanup, one, render } from './helpers/dom'

vi.mock('recharts', () => {
  const Nothing = () => null
  return Object.fromEntries(
    ['Area', 'Bar', 'CartesianGrid', 'ComposedChart', 'Line', 'Rectangle', 'ResponsiveContainer', 'Tooltip', 'XAxis', 'YAxis'].map((name) => [name, Nothing])
  )
})
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { AdminAttentionCenter } from '@/components/admin/dashboard/AdminAttentionCenter'
import { AdminFunnelChart } from '@/components/admin/dashboard/AdminFunnelChart'
import { AdminLearningActivityChart } from '@/components/admin/dashboard/AdminLearningActivityChart'
import { AdminRecentActivityList } from '@/components/admin/dashboard/AdminRecentActivityList'
import { NorthStarTileView } from '@/components/admin/dashboard/OverviewNorthStarTile'
import { toPlotRows } from '@/components/admin/dashboard/TimeSeriesChart'
import type { AdminAttentionItem, AdminTimeSeriesPoint } from '@/lib/admin/types'

afterEach(cleanup)

const capstones: AdminAttentionItem = {
  id: 'pending-capstones',
  label: 'Capstones to review',
  count: 7,
  severity: 'warning',
  href: '/admin/moderation?tab=capstones',
  actionLabel: 'Review',
}

describe('AdminAttentionCenter', () => {
  it('shows each count once and links the whole row', async () => {
    await render(<AdminAttentionCenter items={[capstones, { ...capstones, id: 'none', label: 'Nothing here', count: 0, severity: 'healthy' }]} />)

    expect(all('a')).toHaveLength(1)
    const row = one('a')
    expect(row.getAttribute('href')).toBe('/admin/moderation?tab=capstones')
    expect(row.textContent?.match(/7/g)).toHaveLength(1)
    expect(document.body.textContent).not.toContain('Nothing here')
  })

  it('does not call it all clear when some counts could not be read', async () => {
    await render(<AdminAttentionCenter items={[]} />)
    expect(document.body.textContent).toContain('Nothing is waiting for you')

    await render(<AdminAttentionCenter items={[]} partial />)
    expect(document.body.textContent).not.toContain('Nothing is waiting for you')
  })
})

describe('AdminFunnelChart', () => {
  it('shows people and the share of sign-ups, and draws a small step at its real size', async () => {
    const container = await render(
      <AdminFunnelChart
        stages={[
          { key: 'signed_up', label: 'Signed up', count: 1000, pctOverall: 100 },
          { key: 'full_certificate', label: 'Earned the full certificate', count: 5, pctOverall: 0.5 },
        ]}
      />
    )
    const [, last] = all('li')
    expect(last.textContent).toContain('5 people, 0.5%')
    expect(container.querySelectorAll<HTMLElement>('[style]')[1].style.width).toBe('0.5%')
  })

  it('says the steps failed instead of "nobody has signed up"', async () => {
    await render(<AdminFunnelChart stages={[]} failed />)
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
    expect(document.body.textContent).not.toContain('Nobody has signed up')
  })
})

describe('NorthStarTileView', () => {
  it('names the comparison: the same days of last week', async () => {
    await render(
      <NorthStarTileView
        failed={false}
        summary={{ thisWeekStart: '2026-12-21', lastWeekStart: '2026-12-14', thisWeek: 9, lastWeekToDate: 12, delta: -3, trendPct: -25 }}
      />
    )
    expect(document.body.textContent).toContain('Same days last week, from 14 Dec')
    expect(document.body.textContent).toContain('3 fewer than the same days last week (-25%)')
  })
})

describe('AdminRecentActivityList', () => {
  it('tells a failed load from an empty list', async () => {
    await render(<AdminRecentActivityList items={[]} />)
    expect(document.body.textContent).toContain('No activity yet')
    await render(<AdminRecentActivityList items={[]} failed />)
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
  })
})

describe('activity charts', () => {
  const day = (date: string, lessonsCompleted: number, questionsAnswered: number, inProgress?: true): AdminTimeSeriesPoint => ({
    date,
    label: date.slice(5),
    newUsers: 0,
    activeLearners: 0,
    returningLearners: 0,
    lessonsCompleted,
    questionsAnswered,
    capstonesSubmitted: 0,
    ...(inProgress && { inProgress }),
  })

  it('ends the solid line on the last finished day and draws the running day as its own piece', () => {
    const rows = toPlotRows([day('2026-12-21', 4, 0), day('2026-12-22', 6, 0), day('2026-12-23', 1, 0, true)], ['lessonsCompleted'])

    expect(rows.map((row) => row['lessonsCompleted:done'])).toEqual([4, 6, null])
    expect(rows.map((row) => row['lessonsCompleted:running'])).toEqual([null, 6, 1])
    expect(rows[2].day).toBe('23 Dec')
  })

  it('has a table with the same numbers, and marks today as unfinished', async () => {
    await render(<AdminLearningActivityChart data={[day('2026-12-22', 6, 40), day('2026-12-23', 1, 3, true)]} />)

    expect(all('table tr').map((row) => row.textContent)).toEqual(['DayLessons', '22 Dec 20266', '23 Dec 2026 (so far)1'])
  })
})
