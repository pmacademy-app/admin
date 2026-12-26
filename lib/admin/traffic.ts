/**
 * The Page views, Journey and Clicks tabs: their shapes, and the grouping by day, week and month.
 * Pure and safe for the browser. Every date here is a YYYY-MM-DD day in India time.
 */
import { formatDateKey, formatNumber } from './format'
import type { Measured, PageViewRow } from './measurement'

export type Group = 'day' | 'week' | 'month'
export const GROUPS: readonly Group[] = ['day', 'week', 'month']

/** Earlier days were imported from Google Analytics, which gave no visits and no sources. */
export const VISITS_FROM = '2026-12-26'
/** The first days of our own click counts and of the saved quick tour. */
export const CLICKS_FROM = '2026-12-27'
export const TOUR_FROM = '2026-12-27'

export interface ClickRow {
  click_date: string
  path: string
  target: string
  kind: string
  clicks: number
}

export interface TourCounts {
  finished: number
  skipped: number
  opened: number
  notOpened: number
  notRecorded: number
}

/** The people who signed up on one day, and how far they have got by now. */
export interface JourneyDay {
  date: string
  signedUp: number
  onboarded: number
  opened: number
  finished: number
  tour: TourCounts
  /** Skips by the step the person was on. Step 0 is "not recorded". */
  skippedAt: Record<number, number>
}

export interface JourneyData {
  days: JourneyDay[]
  /** Public page views per day, or 'missing' when the table is not there. */
  views: Measured<Array<{ date: string; landings: number; signupViews: number }>>
  firstViewDay: string | null
}

/** `firstDay` is the first day the table holds: earlier days are unknown, not zero. */
export interface Counted<Row> {
  firstDay: string | null
  rows: Row[]
  /** The range holds more rows than are read, so none are sent and nothing can be added up. */
  tooMany?: boolean
}

export interface AdminTrafficData {
  from: string
  to: string
  today: string
  pageViews?: Measured<Counted<PageViewRow>>
  journey?: JourneyData
  clicks?: Measured<Counted<ClickRow>>
}

const DAY_MS = 86_400_000
const at = (key: string) => Date.parse(`${key}T00:00:00Z`)
const toKey = (time: number) => new Date(time).toISOString().slice(0, 10)

export const addToKey = (key: string, days: number) => toKey(at(key) + days * DAY_MS)
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY_MS) + 1

/** The first day of the day, Monday week or month that holds `key`. */
export function periodStart(key: string, group: Group): string {
  if (group === 'day') return key
  if (group === 'month') return `${key.slice(0, 7)}-01`
  return addToKey(key, -((new Date(at(key)).getUTCDay() + 6) % 7))
}

function periodEnd(start: string, group: Group): string {
  if (group === 'day') return start
  if (group === 'week') return addToKey(start, 6)
  const date = new Date(at(start))
  return toKey(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))
}

export const defaultGroup = (days: number): Group => (days <= 31 ? 'day' : days <= 26 * 7 ? 'week' : 'month')

export interface Period {
  start: string
  /** The days of this period that are counted. */
  from: string
  to: string
  label: string
  /** Cut by the range, or still running: not comparable with a whole one. */
  partial: boolean
  running: boolean
}

function periodName(start: string, end: string, group: Group): string {
  if (group === 'day') return formatDateKey(start)
  if (group === 'month') return formatDateKey(start).replace(/^1 /, '')
  const [first, last] = [formatDateKey(start), formatDateKey(end)]
  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  if (!sameYear) return `${first} to ${last}`
  const from = start.slice(0, 7) === end.slice(0, 7) ? String(Number(start.slice(8))) : formatDateKey(start, 'short')
  return `${from} to ${last}`
}

/** Every period that touches `from` to `to`, oldest first. */
export function periodsBetween(from: string, to: string, today: string, group: Group): Period[] {
  const periods: Period[] = []
  for (let start = periodStart(from, group); start <= to; start = addToKey(periodEnd(start, group), 1)) {
    const end = periodEnd(start, group)
    const running = start <= today && today <= end
    const cut = start < from || end > to
    const partial = running || cut
    const note = !partial ? '' : group === 'day' ? ' (so far)' : ` (part of a ${group})`
    periods.push({
      start,
      from: start < from ? from : start,
      to: end > to ? to : end,
      label: periodName(start, end, group) + note,
      partial,
      running,
    })
  }
  return periods
}

/**
 * "+12%" against the period before. Null unless both are whole and there was something before.
 * `began` is the day counting started: it was only part of a day, so nothing is compared with it.
 */
export function changeFrom(periods: readonly Period[], values: readonly number[], index: number, began?: string): string | null {
  const before = values[index - 1]
  if (index === 0 || periods[index].partial || periods[index - 1].partial || periods[index - 1].from === began || !before) return null
  const percent = Math.round(((values[index] - before) / before) * 100)
  return `${percent > 0 ? '+' : ''}${percent}%`
}

/** A count that only exists from `since` on. A range that starts earlier never shows it as whole. */
export function sinceText(count: number, from: string, to: string, since: string | null): string {
  if (since === null || to < since) return 'Not recorded'
  return from < since ? `${formatNumber(count)} (from ${formatDateKey(since, 'short')} only)` : formatNumber(count)
}

export const visitsText = (count: number, from: string, to: string) => sinceText(count, from, to, VISITS_FROM)

export const PAGE_GROUPS = ['Blog', 'Curriculum and lessons', 'Glossary', 'Frameworks', 'Home', 'Other'] as const

export function groupOf(path: string): (typeof PAGE_GROUPS)[number] {
  if (path === '/') return 'Home'
  const section = path.split('/')[1]
  if (section === 'blog') return 'Blog'
  if (section === 'curriculum' || section === 'lessons') return 'Curriculum and lessons'
  if (section === 'glossary') return 'Glossary'
  return section === 'frameworks' ? 'Frameworks' : 'Other'
}

/** Rows added up under a name, largest first. */
export function totalsBy<Row>(
  rows: readonly Row[],
  name: (row: Row) => string,
  count: (row: Row) => number,
  second: (row: Row) => number = () => 0
): Array<{ name: string; count: number; second: number; row: Row }> {
  const totals = new Map<string, { name: string; count: number; second: number; row: Row }>()
  for (const row of rows) {
    const key = name(row)
    const entry = totals.get(key) ?? { name: key, count: 0, second: 0, row }
    entry.count += count(row)
    entry.second += second(row)
    totals.set(key, entry)
  }
  return [...totals.values()].sort((a, b) => b.count - a.count || b.second - a.second || a.name.localeCompare(b.name))
}
