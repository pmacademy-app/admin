/**
 * Learners by state for each of the last 8 full weeks (Monday to Sunday in the console's time
 * zone). "Active" means earned XP, as everywhere else in analytics, and like analytics every
 * account counts.
 */
import { fetchAllRows } from '@/lib/db/pagination'
import { fetchActiveUsers } from './analytics-rpc'
import { DASHBOARD_TIME_ZONE, addDays, startOfDay, toDateKey } from './dashboard-aggregation'

import type { AdminLearnerStateWeek } from './types'

const SHOWN_WEEKS = 8
/** Weeks before a week that decide between returned, at risk and dormant. */
const LOOKBACK = 4

export interface Week {
  start: Date
  /** Exclusive: the start of the next week. */
  end: Date
}

/** The full weeks before the one `now` is in, oldest first. */
export function fullWeeks(now: Date, count = SHOWN_WEEKS + LOOKBACK, timeZone = DASHBOARD_TIME_ZONE): Week[] {
  const today = startOfDay(now, timeZone)
  const sinceMonday = (new Date(`${toDateKey(today, timeZone)}T00:00:00Z`).getUTCDay() + 6) % 7
  const monday = startOfDay(addDays(today, -sinceMonday), timeZone)
  const startOfWeek = (back: number) => startOfDay(addDays(monday, -7 * back), timeZone)
  return Array.from({ length: count }, (_, i) => ({ start: startOfWeek(count - i), end: startOfWeek(count - i - 1) }))
}

/**
 * Puts everyone signed up by a week's end into one state. `active[i]` is who was active in
 * `weeks[i]`. The first four weeks only serve as history, so they get no row.
 */
export function sortLearnerStates(
  users: ReadonlyArray<{ id: string; created_at: string }>,
  weeks: readonly Week[],
  active: ReadonlyArray<ReadonlySet<string>>,
  timeZone = DASHBOARD_TIME_ZONE
): AdminLearnerStateWeek[] {
  return weeks.slice(LOOKBACK).map((week, offset) => {
    const w = offset + LOOKBACK
    const row: AdminLearnerStateWeek = {
      weekStart: toDateKey(week.start, timeZone),
      new: 0,
      active: 0,
      returned: 0,
      atRisk: 0,
      dormant: 0,
    }
    for (const user of users) {
      const signedUp = Date.parse(user.created_at)
      if (signedUp >= week.end.getTime()) continue
      if (signedUp >= week.start.getTime()) {
        row.new += 1
        continue
      }
      const activeBefore = active.slice(w - LOOKBACK, w).some((ids) => ids.has(user.id))
      if (!active[w].has(user.id)) row[activeBefore ? 'atRisk' : 'dormant'] += 1
      else if (!activeBefore && signedUp < weeks[w - LOOKBACK].start.getTime()) row.returned += 1
      else row.active += 1
    }
    return row
  })
}

/** Null when a read failed. */
export async function loadLearnerStates(supabase: unknown, now = new Date()): Promise<AdminLearnerStateWeek[] | null> {
  const weeks = fullWeeks(now)
  const client = supabase as ReturnType<typeof import('@/lib/supabase').createServiceRoleClient>
  try {
    const [users, ...active] = await Promise.all([
      fetchAllRows<{ id: string; created_at: string }>((from, to) =>
        client.from('users').select('id, created_at').order('id').range(from, to)
      ),
      // p_to is inclusive.
      ...weeks.map(({ start, end }) =>
        fetchActiveUsers(supabase, start.toISOString(), new Date(end.getTime() - 1).toISOString())
      ),
    ])
    const sets = active.flatMap((week) => (week ? [week.active] : []))
    return sets.length === weeks.length ? sortLearnerStates(users, weeks, sets) : null
  } catch (err) {
    console.error('[LearnerStates] could not be read:', err)
    return null
  }
}
