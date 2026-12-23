import type { Json } from '@/types/database'

import { fetchAllRows } from '@/lib/db/pagination'

import { createServiceRoleClient } from '../supabase'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { cacheWithMaxAge } from './bounded-cache'

/**
 * North-star metric for the admin overview (PROD-15).
 *
 * "Weekly mastering learners": distinct learners who, in an ISO week (Monday start, UTC),
 * completed a lesson with a score of 70 or more or submitted a capstone. The
 * public.weekly_mastering_learners view (20261024000001_product_events.sql) answers that for
 * whole weeks only. The tile compares a week that is still running with last week up to the
 * same moment, so this module applies the view's definition to the events themselves.
 *
 * Same contract as the other overview loaders in dashboard-service.ts: service-role client
 * only, cached for 90s under the dashboard tag, and never throws (a failure returns zeros with
 * `failed: true`, and a failure is not cached).
 */

const NORTH_STAR_CACHE_SECONDS = 90
const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS
const MASTERY_SCORE = 70

interface MasteryEventRow {
  user_id: string | null
  event_name: string
  properties: Json
}

export interface NorthStarSummary {
  /** ISO date (YYYY-MM-DD) of the Monday that starts the current UTC week. */
  thisWeekStart: string
  /** ISO date of the Monday that starts the previous UTC week. */
  lastWeekStart: string
  /** Mastering learners so far this week (the week is still running). */
  thisWeek: number
  /** Mastering learners from last week's Monday up to this same moment last week. */
  lastWeekToDate: number
  /** thisWeek minus lastWeekToDate. */
  delta: number
  /** Percent change against last week, one decimal; null when last week was zero. */
  trendPct: number | null
}

export interface NorthStarSlice extends NorthStarSummary {
  failed: boolean
}

/** The Monday (UTC) that starts the ISO week containing `now`, as YYYY-MM-DD. */
export function isoWeekStartUtc(now: Date): string {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  // getUTCDay: Sunday 0 .. Saturday 6. Days since Monday: Monday 0 .. Sunday 6.
  const daysSinceMonday = (now.getUTCDay() + 6) % 7
  return new Date(midnight - daysSinceMonday * DAY_MS).toISOString().slice(0, 10)
}

function summarize(now: Date, thisWeek: number, lastWeekToDate: number): NorthStarSummary {
  const delta = thisWeek - lastWeekToDate
  return {
    thisWeekStart: isoWeekStartUtc(now),
    lastWeekStart: isoWeekStartUtc(new Date(now.getTime() - WEEK_MS)),
    thisWeek,
    lastWeekToDate,
    delta,
    trendPct: lastWeekToDate > 0 ? Math.round((delta / lastWeekToDate) * 1000) / 10 : null,
  }
}

/** The view's rule: a submitted capstone, or a lesson whose score is a JSON number of 70 or more. */
function showsMastery({ event_name, properties }: MasteryEventRow): boolean {
  if (event_name === 'capstone_submitted') return true
  const score = properties && typeof properties === 'object' && !Array.isArray(properties) ? properties.score : null
  return typeof score === 'number' && score >= MASTERY_SCORE
}

/** Distinct mastering learners from the Monday of the week containing `until`, up to `until`. */
async function countMasteringLearners(until: Date): Promise<number> {
  const supabase = createServiceRoleClient()
  const rows = await fetchAllRows<MasteryEventRow>((from, to) =>
    supabase
      .from('product_events')
      .select('user_id, event_name, properties')
      .in('event_name', ['lesson_completed', 'capstone_submitted'])
      .gte('occurred_at', `${isoWeekStartUtc(until)}T00:00:00.000Z`)
      .lte('occurred_at', until.toISOString())
      .order('id')
      .range(from, to)
  )
  return new Set(rows.flatMap((row) => (row.user_id && showsMastery(row) ? [row.user_id] : []))).size
}

async function computeNorthStar(now: Date): Promise<NorthStarSummary> {
  const [thisWeek, lastWeekToDate] = await Promise.all([
    countMasteringLearners(now),
    countMasteringLearners(new Date(now.getTime() - WEEK_MS)),
  ])
  return summarize(now, thisWeek, lastWeekToDate)
}

/** Cached, never-throwing loader for the overview tile. */
export async function loadNorthStar(now: Date = new Date()): Promise<NorthStarSlice> {
  try {
    const cached = cacheWithMaxAge(() => computeNorthStar(now), ['admin-dashboard', 'north-star', isoWeekStartUtc(now)], {
      revalidate: NORTH_STAR_CACHE_SECONDS,
      tags: [ADMIN_CACHE_TAGS.dashboard],
    })
    return { ...(await cached()), failed: false }
  } catch (err) {
    console.warn('[north-star] loader failed:', err)
    return { ...summarize(now, 0, 0), failed: true }
  }
}
