import { describe, expect, it } from 'vitest'
import { toCsv } from '@/components/admin/analytics/key-numbers-csv'
import { changeFrom, defaultGroup, periodsBetween, visitsText } from '@/lib/admin/traffic'
import { journeyDays, loadTraffic } from '@/lib/admin/traffic-service'
import { resolveRange } from '@/lib/admin/dashboard-aggregation'
import { CommsDb } from './helpers/comms-db-fake'

describe('grouping by period', () => {
  it('keeps a Monday week together across a year end', () => {
    const [week, next] = periodsBetween('2026-12-28', '2027-01-10', '2027-02-01', 'week')
    expect(week).toMatchObject({ start: '2026-12-28', label: '28 Dec 2026 to 3 Jan 2027', partial: false })
    expect(next).toMatchObject({ start: '2027-01-04', label: '4 to 10 Jan 2027' })
  })

  it('marks a cut first period and a running last one, and gives them no change figure', () => {
    const periods = periodsBetween('2026-10-15', '2026-12-10', '2026-12-10', 'month')
    expect(periods.map((p) => [p.label, p.partial, p.running])).toEqual([
      ['Oct 2026 (part of a month)', true, false],
      ['Nov 2026', false, false],
      ['Dec 2026 (part of a month)', true, true],
    ])
    expect([0, 1, 2].map((index) => changeFrom(periods, [10, 20, 5], index))).toEqual([null, null, null])
    const whole = periodsBetween('2026-10-01', '2026-11-30', '2026-12-10', 'month')
    expect(changeFrom(whole, [10, 15], 1)).toBe('+50%')
  })

  it('gives no change figure against the day counting began, which was only part of a day', () => {
    const days = periodsBetween('2026-12-27', '2026-12-29', '2027-01-05', 'day')
    expect([1, 2].map((index) => changeFrom(days, [10, 20, 30], index, '2026-12-27'))).toEqual([null, '+50%'])
  })

  it('picks the grouping by the length of the range', () => {
    expect([31, 32, 182, 183].map(defaultGroup)).toEqual(['day', 'week', 'week', 'month'])
  })

  it('never shows visits as whole when some days did not record them', () => {
    expect(visitsText(0, '2026-12-20', '2026-12-25')).toBe('Not recorded')
    expect(visitsText(7, '2026-12-20', '2026-12-31')).toBe('7 (from 26 Dec only)')
    expect(visitsText(7, '2026-12-26', '2026-12-31')).toBe('7')
  })

  it('does not let a visitor label become a spreadsheet formula', () => {
    expect(toCsv([['=1+1', 3]])).toBe(`"'=1+1","3"`)
  })
})

describe('journeyDays', () => {
  const user = (id: string, created_at: string, over: object = {}) => ({ id, created_at, onboarding_completed: false, ...over })

  it('groups sign-ups by India day with the funnel definitions and the tour states', () => {
    const days = journeyDays(
      [
        user('a', '2026-12-26T19:00:00Z', { onboarding_completed: true, tour_status: 'skipped', tour_step: 3 }),
        user('b', '2026-12-27T05:00:00Z', { tour_status: null }),
        user('old', '2026-12-01T05:00:00Z'),
      ],
      [
        { user_id: 'a', status: 'completed' },
        { user_id: 'b', status: 'in_progress' },
      ]
    )
    expect(days.map((day) => day.date)).toEqual(['2026-12-01', '2026-12-27'])
    expect(days[0].tour.notRecorded).toBe(1)
    expect(days[1]).toMatchObject({ signedUp: 2, onboarded: 1, opened: 2, finished: 1, skippedAt: { 3: 1 } })
    expect(days[1].tour).toMatchObject({ skipped: 1, notOpened: 1, notRecorded: 0 })
  })
})

describe('loadTraffic', () => {
  const now = new Date()
  const range = resolveRange('30d')

  it('starts all time at the first day with page views, imported days included', async () => {
    const db = new CommsDb({
      page_views: [{ view_date: '2026-08-12', path: '/', source: 'google_analytics', views: 4, landings: 0 }],
    })
    const loaded = await loadTraffic(db as never, 'page-views', { ...range, key: 'all' }, now)
    expect(loaded.traffic.from).toBe('2026-08-12')
    expect(loaded.traffic.pageViews).toMatchObject({ firstDay: '2026-08-12', rows: [{ views: 4 }] })
  })

  it('reads no click rows and says so when a range holds more than the limit', async () => {
    const click_counts = Array.from({ length: 20_001 }, (_, index) => ({
      click_date: now.toISOString().slice(0, 10), path: '/', target: `t${index}`, kind: 'link', clicks: 1,
    }))
    const db = new CommsDb({ click_counts })
    const loaded = await loadTraffic(db as never, 'clicks', { ...range, end: new Date(now.getTime() + 86_400_000) }, now)
    expect(loaded.traffic.clicks).toMatchObject({ rows: [], tooMany: true })
  })

  it('says not collected yet while the clicks table is missing', async () => {
    const db = new CommsDb()
    db.fail('click_counts', 'select', { code: 'PGRST205', message: 'Could not find the table' })
    expect((await loadTraffic(db as never, 'clicks', range, now)).traffic.clicks).toBe('missing')
  })
})
