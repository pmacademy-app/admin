/**
 * The one place the admin console turns dates and numbers into text.
 *
 * Every function here returns the same string on the server and in the browser. The
 * console used `toLocaleString()` before, which follows the locale and time zone of
 * whichever machine runs it: Vercel (UTC, en-US) rendered one string, the browser (IST)
 * another, and React threw a hydration error on almost every page. Two rules keep that
 * from coming back:
 *
 * 1. The time zone is fixed. It never comes from the host.
 * 2. The output is assembled by hand from numeric parts, because ICU versions disagree on
 *    separators ("1:55 am" with a narrow no-break space in one, a plain space in the other).
 *
 * `admin-format.test.ts` fails if a component calls `toLocale*String` directly.
 */

/** Time zone for every date shown in the console, and the default for dashboard day windows. */
export const ADMIN_TIME_ZONE = 'Asia/Kolkata'

/** Shown in place of a missing or unreadable value. */
export const EMPTY_VALUE = '-'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

type DateInput = string | number | Date | null | undefined

interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
    formatters.set(timeZone, formatter)
  }
  return formatter
}

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function wallClock(value: DateInput, timeZone: string): WallClock | null {
  const date = toDate(value)
  if (!date) return null
  const parts = formatterFor(timeZone).formatToParts(date)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute') }
}

function clock({ hour, minute }: WallClock): string {
  const suffix = hour < 12 ? 'AM' : 'PM'
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')} ${suffix}`
}

/** "23 Dec 2026" */
export function formatDate(value: DateInput, timeZone: string = ADMIN_TIME_ZONE): string {
  const c = wallClock(value, timeZone)
  return c ? `${c.day} ${MONTHS[c.month - 1]} ${c.year}` : EMPTY_VALUE
}

/** "23 Dec" for chart axes and other tight spots. */
export function formatShortDate(value: DateInput, timeZone: string = ADMIN_TIME_ZONE): string {
  const c = wallClock(value, timeZone)
  return c ? `${c.day} ${MONTHS[c.month - 1]}` : EMPTY_VALUE
}

/** "23 Dec 2026, 1:55 AM" */
export function formatDateTime(value: DateInput, timeZone: string = ADMIN_TIME_ZONE): string {
  const c = wallClock(value, timeZone)
  return c ? `${c.day} ${MONTHS[c.month - 1]} ${c.year}, ${clock(c)}` : EMPTY_VALUE
}

/** "1:55 AM" */
export function formatTime(value: DateInput, timeZone: string = ADMIN_TIME_ZONE): string {
  const c = wallClock(value, timeZone)
  return c ? clock(c) : EMPTY_VALUE
}

/**
 * Formats a calendar date key (YYYY-MM-DD) as itself. A key names a day, not an instant, so
 * no time zone is applied: shifting "2026-12-23" into another zone would show the wrong day.
 */
export function formatDateKey(key: string | null | undefined, style: 'full' | 'short' = 'full'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(key ?? '')
  if (!match) return EMPTY_VALUE
  const month = MONTHS[Number(match[2]) - 1]
  if (!month) return EMPTY_VALUE
  const short = `${Number(match[3])} ${month}`
  return style === 'short' ? short : `${short} ${match[1]}`
}

/** "12,345". Grouping is fixed to thousands so server and browser agree. */
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY_VALUE
  const negative = value < 0
  const [whole, fraction] = String(Math.abs(value)).split('.')
  // Exponent notation (1e21 and up) has no digits to group.
  if (whole.includes('e')) return String(value)
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''}`
}

/** "1 user", "2 users", "1,204 users". Pass the plural when it is not just an added "s". */
export function pluralize(count: number, singular: string, plural: string = `${singular}s`): string {
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`
}

/** Turns a stored key such as `needs_info` or `dead-letter` into "Needs info" / "Dead letter". */
export function humanizeKey(value: string | null | undefined): string {
  const words = (value ?? '').replace(/[_\-.]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : EMPTY_VALUE
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * ISO instant to the value of an `<input type="datetime-local">`, in the browser's own zone.
 * `toISOString().slice(0, 16)` looks right but writes UTC into a field the browser reads as
 * local time, so every save moved the time by the UTC offset. Call this only in the browser.
 */
export function toDateTimeLocalValue(value: DateInput): string {
  const date = toDate(value)
  if (!date) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Value of an `<input type="datetime-local">` to an ISO instant, or null when it is empty or invalid. */
export function fromDateTimeLocalValue(value: string | null | undefined): string | null {
  return toDate(value)?.toISOString() ?? null
}
