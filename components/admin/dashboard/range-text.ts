import { endOfDay, previousRange } from '@/lib/admin/dashboard-aggregation'
import { formatShortDate } from '@/lib/admin/format'
import type { AdminDateRange } from '@/lib/admin/types'

const PRESETS: Partial<Record<AdminDateRange['key'], string>> = {
  today: 'today',
  '7d': 'last 7 days',
  '30d': 'last 30 days',
  '90d': 'last 90 days',
  all: 'all time',
}

export interface RangeText {
  /** For a tile: "last 30 days", or the dates of a custom range. */
  window: string
  /** For a sentence: "in the last 30 days", or "from 1 Dec to 9 Dec". */
  during: string
  /** The days that are counted: "24 Nov to 23 Dec". */
  dates: string
  /** For a page: which days are counted and which days they are compared with. */
  comparison: string
}

/** Says in words what a range covers, so no number stands without its period. */
export function describeRange(range: AdminDateRange): RangeText {
  // A range read from the cache carries its dates as text.
  const current = { ...range, start: new Date(range.start), end: new Date(range.end) }
  const span = ({ start, end }: { start: Date; end: Date }) => {
    const [first, last] = [start, end].map((date) => formatShortDate(date, range.timeZone))
    return first === last ? first : `${first} to ${last}`
  }
  const dates = span(current)
  const before = span(previousRange(current))
  const stillRunning = current.end.getTime() < endOfDay(current.end, range.timeZone).getTime()

  const preset = PRESETS[range.key]

  return {
    window: preset ?? dates,
    during: range.key === 'today' ? 'today' : range.key === 'all' ? 'since the start' : preset ? `in the ${preset}` : dates.includes(' to ') ? `from ${dates}` : `on ${dates}`,
    dates,
    comparison: stillRunning
      ? `${dates} so far, compared with ${before} up to the same time of day.`
      : `${dates}, compared with ${before}.`,
  }
}
