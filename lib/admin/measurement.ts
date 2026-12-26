/**
 * Reads of the measurement tables. Their SQL may not be applied yet, so a missing table is
 * 'missing' ("not collected yet") and never an error.
 */
import { fetchAllRows, type PageResult } from '@/lib/db/pagination'
import type { createServiceRoleClient } from '@/lib/supabase'
import { DASHBOARD_TIME_ZONE, addDays, startOfDay, toDateKey } from './dashboard-aggregation'
import { isMissingTableError } from './ops-signals'

type Client = ReturnType<typeof createServiceRoleClient>

export type Measured<T> = T | 'missing'

const STOP_DAYS = 30

/** Every row, or 'missing' when the table does not exist. Other failures throw. */
export async function optionalRows<T>(build: (from: number, to: number) => unknown): Promise<Measured<T[]>> {
  let missing = false
  try {
    return await fetchAllRows<T>(async (from, to) => {
      const page = (await build(from, to)) as PageResult<T>
      missing = isMissingTableError(page.error)
      return page
    })
  } catch (err) {
    if (missing) return 'missing'
    throw err
  }
}

/* ─── Saved weekly totals ─────────────────────────────────────────────────── */

export interface WeeklyRow {
  weekStart: string
  name: string
  totals: Record<string, unknown>
  /** The week that is still running. */
  unfinished: boolean
}

function mondayKey(now: Date): string {
  const today = toDateKey(now, DASHBOARD_TIME_ZONE)
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  return toDateKey(addDays(startOfDay(now, DASHBOARD_TIME_ZONE), -sinceMonday), DASHBOARD_TIME_ZONE)
}

/** `name` is 'learning' or a pattern such as 'email:%'. Newest week first. */
export async function loadWeeklyTotals(supabase: Client, name: string, now = new Date()): Promise<Measured<WeeklyRow[]>> {
  const rows = await optionalRows<{ week_start: string; name: string; totals: unknown }>((from, to) =>
    supabase
      .from('weekly_totals')
      .select('week_start, name, totals')
      .like('name', name)
      .order('week_start', { ascending: false })
      .order('name')
      .range(from, to)
  )
  if (rows === 'missing') return rows
  const current = mondayKey(now)
  return rows.map((row) => ({
    weekStart: row.week_start,
    name: row.name,
    totals: (row.totals ?? {}) as Record<string, unknown>,
    unfinished: row.week_start === current,
  }))
}

/* ─── Where people stop inside a lesson ───────────────────────────────────── */

export interface LessonStops {
  lessonId: string
  title: string
  learners: number
  /** Never read to the end. */
  stopped: number
  /** Learners by furthest stage, 0 (opened) to 5 (quiz opened). */
  stages: number[]
}

export function lessonStops(
  rows: ReadonlyArray<{ user_id: string; lesson_id: string; stage: number }>,
  titles: ReadonlyMap<string, string>
): LessonStops[] {
  const furthest = new Map<string, Map<string, number>>()
  for (const { user_id, lesson_id, stage } of rows) {
    const learners = furthest.get(lesson_id) ?? new Map<string, number>()
    learners.set(user_id, Math.max(stage, learners.get(user_id) ?? 0))
    furthest.set(lesson_id, learners)
  }
  return [...furthest]
    .map(([lessonId, learners]) => {
      const stages = [0, 0, 0, 0, 0, 0]
      for (const stage of learners.values()) stages[stage] += 1
      return {
        lessonId,
        title: titles.get(lessonId) ?? lessonId,
        learners: learners.size,
        stopped: stages[0] + stages[1] + stages[2] + stages[3],
        stages,
      }
    })
    .sort((a, b) => b.stopped - a.stopped || b.learners - a.learners || a.title.localeCompare(b.title))
}

export async function loadLessonStops(
  supabase: Client,
  titles: ReadonlyMap<string, string>,
  now = new Date()
): Promise<Measured<LessonStops[]>> {
  const since = toDateKey(addDays(startOfDay(now, DASHBOARD_TIME_ZONE), 1 - STOP_DAYS), DASHBOARD_TIME_ZONE)
  const rows = await optionalRows<{ user_id: string; lesson_id: string; stage: number }>((from, to) =>
    supabase.from('lesson_study').select('user_id, lesson_id, stage').gte('study_date', since).order('id').range(from, to)
  )
  return rows === 'missing' ? rows : lessonStops(rows, titles)
}

/* ─── Public page views ───────────────────────────────────────────────────── */

export interface PageViewRow {
  view_date: string
  path: string
  source: string
  views: number
  landings: number
}
