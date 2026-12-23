import { formatDateKey } from '@/lib/admin/format'
import { calculateWeekStart } from '@/lib/leaderboard'

/** How many weeks the selector lists. */
const WEEKS = 12

const addDays = (key: string, days: number) => {
  const date = new Date(`${key}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** The Monday of the week in the address. Anything that is not a past or current week is this week. */
export function parseWeek(value: string | undefined, thisWeek: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return thisWeek
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return thisWeek
  const monday = calculateWeekStart(date)
  return monday < thisWeek ? monday : thisWeek
}

/** "21 to 27 Dec 2026", or "30 Nov to 6 Dec 2026" across two months. */
export function weekSpan(monday: string): string {
  const sunday = addDays(monday, 6)
  const end = formatDateKey(sunday)
  if (monday.slice(0, 4) !== sunday.slice(0, 4)) return `${formatDateKey(monday)} to ${end}`
  const start = formatDateKey(monday, 'short')
  return `${monday.slice(5, 7) === sunday.slice(5, 7) ? start.split(' ')[0] : start} to ${end}`
}

/** This week and the ones before it, newest first. An older week from a link comes last. */
export function weekOptions(thisWeek: string, selected: string): Array<{ value: string; label: string }> {
  const weeks = Array.from({ length: WEEKS }, (_, index) => addDays(thisWeek, index * -7))
  if (!weeks.includes(selected)) weeks.push(selected)
  return weeks.map((monday, index) => ({
    value: monday,
    label: index === 0 ? `This week, ${weekSpan(monday)}` : weekSpan(monday),
  }))
}
