import type {
  AdminDateRange,
  AdminDateRangeKey,
  AdminFunnelStage,
  AdminTimeSeriesPoint,
} from './types'
import { getAdminTimezone } from './security-digest/time'

/**
 * Pure aggregation helpers for the Phase 2 Admin Dashboard.
 *
 * These functions contain NO database access — they transform raw row arrays
 * into dashboard-ready shapes so the math can be unit-tested in isolation.
 * The service layer is responsible for fetching the raw rows; every date bucketing,
 * funnel conversion, and trend delta lives here.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Timezone used for dashboard date windows and day bucketing.
 *
 * Windows and buckets must agree on the same calendar days — mixing local-time
 * windows with UTC bucketing silently drops/duplicates data around midnight.
 * ADMIN_TIMEZONE overrides it; the default is Asia/Kolkata, the same zone the security
 * summary and every date shown in the console use. It used to be the server's own zone, which
 * is UTC on Vercel, so "today" started at 5:30 AM for the people reading the dashboard.
 */
export const DASHBOARD_TIME_ZONE: string = getAdminTimezone()

interface TzParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const wallClocks = new Map<string, Intl.DateTimeFormat>()

/** One formatter per zone: making one costs far more than using it, and a chart formats every row's date. */
function wallClockOf(timeZone: string): Intl.DateTimeFormat {
  const known = wallClocks.get(timeZone)
  if (known) return known
  const wallClock = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  wallClocks.set(timeZone, wallClock)
  return wallClock
}

/** Wall-clock fields of a Date instant in `timeZone`. */
function tzPartsOf(date: Date, timeZone: string): TzParts {
  const parts = wallClockOf(timeZone).formatToParts(date)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  let hour = get('hour')
  if (hour === 24) hour = 0 // some engines emit '24' for midnight with hour12:false
  return { year: get('year'), month: get('month'), day: get('day'), hour, minute: get('minute'), second: get('second') }
}

/** Builds the Date instant whose wall clock in `timeZone` equals `p` (iterative convergence). */
function instantFromTzParts(p: TzParts, timeZone: string): Date {
  let guess = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second))
  for (let i = 0; i < 3; i++) {
    const wall = tzPartsOf(guess, timeZone)
    const deltaMs =
      (p.year - wall.year) * 365 * DAY_MS +
      (p.month - wall.month) * 31 * DAY_MS +
      (p.day - wall.day) * DAY_MS +
      (p.hour - wall.hour) * 3600_000 +
      (p.minute - wall.minute) * 60_000 +
      (p.second - wall.second) * 1000
    if (deltaMs === 0) break
    guess = new Date(guess.getTime() + deltaMs)
  }
  return guess
}

/** Formats a Date as a calendar date key (YYYY-MM-DD) in `timeZone`. */
export function toDateKey(date: Date, timeZone: string = DASHBOARD_TIME_ZONE): string {
  const { year, month, day } = tzPartsOf(date, timeZone)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const QUARTER_HOUR_MS = 15 * 60 * 1000

/**
 * `toDateKey` for the dates of many rows. A day starts on a quarter hour in every zone, so the
 * rows of one quarter hour share a key and the slow time zone lookup runs once for all of them.
 */
export function dateKeyReader(timeZone: string = DASHBOARD_TIME_ZONE): (date: string | Date) => string {
  const keys = new Map<number, string>()
  return (value) => {
    const date = new Date(value)
    const quarterHour = Math.floor(date.getTime() / QUARTER_HOUR_MS)
    const known = keys.get(quarterHour)
    if (known) return known
    const key = toDateKey(date, timeZone)
    keys.set(quarterHour, key)
    return key
  }
}

/** Local start of the calendar day containing `date`, in `timeZone`. */
export function startOfDay(date: Date, timeZone: string = DASHBOARD_TIME_ZONE): Date {
  const p = tzPartsOf(date, timeZone)
  return instantFromTzParts({ ...p, hour: 0, minute: 0, second: 0 }, timeZone)
}

/** Local end of the calendar day containing `date` (23:59:59.999), in `timeZone`. */
export function endOfDay(date: Date, timeZone: string = DASHBOARD_TIME_ZONE): Date {
  return new Date(startOfDay(addDays(date, 1), timeZone).getTime() - 1)
}

/** Adds whole days to a Date instant (DST-safe for calendar-key purposes). */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS)
}

/**
 * When "the last N days" began: whole calendar days, today included. Every list and number that
 * says "last N days" starts here, so two pages never disagree about the same people.
 */
export function startOfLastDays(days: number, timeZone: string = DASHBOARD_TIME_ZONE): Date {
  return addDays(startOfDay(new Date(), timeZone), -(days - 1))
}

/** Parses a YYYY-MM-DD key as local midnight in `timeZone`. */
export function parseLocalDateKey(key: string, timeZone: string = DASHBOARD_TIME_ZONE): Date {
  const [year, month, day] = key.split('-').map(Number)
  return instantFromTzParts({ year, month, day, hour: 0, minute: 0, second: 0 }, timeZone)
}

/** No learner is older than this. It keeps a mistyped year from asking for thousands of years of days. */
export const EARLIEST_DAY = '2020-01-01'

/**
 * Resolves a range preset (plus optional custom bounds) into an inclusive window.
 *
 * Windows are computed in `timeZone` calendar days and are end-inclusive:
 * `custom` from=2026-08-01 to=2026-08-05 covers the entire local day of Aug 5,
 * and an inverted custom range (from > to) is normalized by swapping bounds.
 *
 * No window ends after now. A custom range that reaches into today or later stops at this
 * moment, like the presets, so it is compared with the same hours of the earlier days. One that
 * has not begun has nothing to show and is answered with the last 30 days.
 */
export function resolveRange(
  key: AdminDateRangeKey,
  from?: string | null,
  to?: string | null,
  timeZone: string = DASHBOARD_TIME_ZONE
): AdminDateRange {
  const now = new Date()

  let start: Date
  let end: Date

  switch (key) {
    case 'today':
      start = startOfDay(now, timeZone)
      end = now
      break
    case '7d':
    case '30d':
    case '90d': {
      const days = key === '7d' ? 7 : key === '30d' ? 30 : 90
      end = now
      start = startOfLastDays(days, timeZone)
      break
    }
    case 'custom':
    default: {
      if (from && to) {
        // Parse both bounds as local midnights, then normalize the order so the
        // window always runs from the earlier day to the later day — an inverted
        // range (from > to) is a user error we silently correct. endOfDay is
        // applied AFTER the swap so the ISO bounds cover both full days.
        const fromDay = parseLocalDateKey(from, timeZone)
        const toDay = parseLocalDateKey(to, timeZone)
        const earlier = fromDay.getTime() <= toDay.getTime() ? fromDay : toDay
        const later = fromDay.getTime() <= toDay.getTime() ? toDay : fromDay
        if (earlier.getTime() <= now.getTime() && toDateKey(later, timeZone) >= EARLIEST_DAY) {
          const lastDayEnd = endOfDay(later, timeZone)
          const firstDay = parseLocalDateKey(EARLIEST_DAY, timeZone)
          start = earlier.getTime() > firstDay.getTime() ? earlier : firstDay
          end = lastDayEnd.getTime() < now.getTime() ? lastDayEnd : now
          break
        }
      }
      // No bounds, or a range before the first learner or after today: the last 30 calendar days.
      end = now
      start = startOfLastDays(30, timeZone)
      break
    }
  }

  return { key, start, end, timeZone }
}

/** Iterates every calendar day in the range (inclusive), oldest first, in the range's timezone. */
export function eachDay(range: AdminDateRange): Date[] {
  const days: Date[] = []
  let cursor = startOfDay(range.start, range.timeZone)
  const endKey = toDateKey(range.end, range.timeZone)
  let guard = 0
  while (toDateKey(cursor, range.timeZone) <= endKey && guard < 1000) {
    days.push(new Date(cursor))
    const next = addDays(cursor, 1)
    // DST guard: advance until the calendar key actually changes.
    cursor = toDateKey(next, range.timeZone) === toDateKey(cursor, range.timeZone) ? addDays(next, 1) : next
    guard++
  }
  return days
}

/**
 * The window a range is compared with: the same number of calendar days, moved back by that
 * many whole days. When the last day is still running it is compared with the same hours of the
 * earlier day, not with a full day.
 */
export function previousRange(range: AdminDateRange): { start: Date; end: Date } {
  const days = eachDay(range).length
  return { start: addDays(range.start, -days), end: addDays(range.end, -days) }
}

/** Marks the chart point of the day that is still running, so it is not read as a drop. */
export function inProgressFlag(dayKey: string, range: AdminDateRange): { inProgress?: true } {
  return dayKey === toDateKey(new Date(), range.timeZone) ? { inProgress: true } : {}
}

/** Counts rows per day key. `getDate` extracts the timestamp from a row. */
export function countByDay<T>(
  rows: T[],
  getDate: (row: T) => string | Date | null | undefined,
  range: AdminDateRange
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const day of eachDay(range)) counts.set(toDateKey(day, range.timeZone), 0)
  const keyOf = dateKeyReader(range.timeZone)
  for (const row of rows) {
    const raw = getDate(row)
    if (!raw) continue
    const key = keyOf(raw)
    if (counts.has(key)) counts.set(key, (counts.get(key) || 0) + 1)
  }
  return counts
}

/** Counts distinct values per day key. `getValue` extracts the grouping value. */
export function countDistinctByDay<T>(
  rows: T[],
  getDate: (row: T) => string | Date | null | undefined,
  getValue: (row: T) => string,
  range: AdminDateRange
): Map<string, Set<string>> {
  const sets = new Map<string, Set<string>>()
  for (const day of eachDay(range)) sets.set(toDateKey(day, range.timeZone), new Set())
  const keyOf = dateKeyReader(range.timeZone)
  for (const row of rows) {
    const raw = getDate(row)
    if (!raw) continue
    const key = keyOf(raw)
    const set = sets.get(key)
    if (set) set.add(getValue(row))
  }
  return sets
}

/** Builds the Learner Activity series (new / active / returning per day). */
export function buildLearnerSeries(params: {
  range: AdminDateRange
  newUsers: Array<{ created_at: string | Date }>
  xpEvents: Array<{ user_id: string; created_at: string | Date }>
  /** Set of user ids that had activity before the window (returning definition). */
  usersActiveBeforeWindow: Set<string>
}): AdminTimeSeriesPoint[] {
  const { range } = params
  const newUsersByDay = countByDay(params.newUsers, (r) => r.created_at, range)
  const activeByDay = countDistinctByDay(params.xpEvents, (r) => r.created_at, (r) => r.user_id, range)

  return eachDay(range).map((day) => {
    const key = toDateKey(day, range.timeZone)
    const activeSet = activeByDay.get(key) || new Set<string>()
    let returning = 0
    for (const userId of activeSet) {
      if (params.usersActiveBeforeWindow.has(userId)) returning++
    }
    return {
      date: key,
      label: key.slice(5), // MM-DD
      newUsers: newUsersByDay.get(key) || 0,
      activeLearners: activeSet.size,
      returningLearners: returning,
      lessonsCompleted: 0,
      questionsAnswered: 0,
      capstonesSubmitted: 0,
      ...inProgressFlag(key, range),
    }
  })
}

/** Builds the Learning Activity series (lessons / answered quiz questions / capstones per day). */
export function buildLearningSeries(params: {
  range: AdminDateRange
  lessonsCompleted: Array<{ completed_at: string | Date }>
  /** `quiz_attempts` rows: one per answered question, not per quiz. */
  answers: Array<{ attempted_at: string | Date }>
  capstonesSubmitted: Array<{ submitted_at: string | Date }>
}): AdminTimeSeriesPoint[] {
  const { range } = params
  const lessonsByDay = countByDay(params.lessonsCompleted, (r) => r.completed_at, range)
  const answersByDay = countByDay(params.answers, (r) => r.attempted_at, range)
  const capstonesByDay = countByDay(params.capstonesSubmitted, (r) => r.submitted_at, range)

  return eachDay(range).map((day) => {
    const key = toDateKey(day, range.timeZone)
    return {
      date: key,
      label: key.slice(5),
      newUsers: 0,
      activeLearners: 0,
      returningLearners: 0,
      lessonsCompleted: lessonsByDay.get(key) || 0,
      questionsAnswered: answersByDay.get(key) || 0,
      capstonesSubmitted: capstonesByDay.get(key) || 0,
      ...inProgressFlag(key, range),
    }
  })
}

const addPoints = (a: AdminTimeSeriesPoint, b: AdminTimeSeriesPoint): AdminTimeSeriesPoint => ({
  ...a,
  newUsers: a.newUsers + b.newUsers,
  activeLearners: a.activeLearners + b.activeLearners,
  returningLearners: a.returningLearners + b.returningLearners,
  lessonsCompleted: a.lessonsCompleted + b.lessonsCompleted,
  questionsAnswered: a.questionsAnswered + b.questionsAnswered,
  capstonesSubmitted: a.capstonesSubmitted + b.capstonesSubmitted,
})

/** Puts series together that each count something else on the same days. */
export function mergeSeries(...series: AdminTimeSeriesPoint[][]): AdminTimeSeriesPoint[] {
  const byDate = new Map<string, AdminTimeSeriesPoint>()
  for (const point of series.flat()) {
    const known = byDate.get(point.date)
    byDate.set(point.date, known ? addPoints(known, point) : point)
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** Builds funnel stages, each as a share of the first one. */
export function buildFunnel(
  stages: Array<{ key: string; label: string; count: number }>
): AdminFunnelStage[] {
  const baseline = stages[0]?.count || 0
  return stages.map((stage) => ({
    ...stage,
    pctOverall: baseline === 0 ? 0 : Math.round((stage.count / baseline) * 1000) / 10,
  }))
}

/** Computes a percentage trend between current and previous period (null when not meaningful). */
export function computeTrend(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || previous === 0) return null
  return Math.round(((current - previous) / previous) * 1000) / 10
}