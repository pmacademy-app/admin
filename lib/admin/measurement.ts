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

const DAY_MS = 86_400_000
const STOP_DAYS = 30
const TOP_PAGES = 100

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

export interface ViewCount {
  name: string
  views: number
  landings: number
}

export interface PageViews {
  total: ViewCount
  daily: Array<{ date: string; label: string; views: number; landings: number; inProgress: boolean }>
  pages: ViewCount[]
  groups: ViewCount[]
  /** Visits that started from each source. */
  sources: ViewCount[]
}

const GROUPS = ['Blog', 'Curriculum and lessons', 'Glossary', 'Frameworks', 'Home', 'Other'] as const

function groupOf(path: string): (typeof GROUPS)[number] {
  if (path === '/') return 'Home'
  const section = path.split('/')[1]
  if (section === 'blog') return 'Blog'
  if (section === 'curriculum' || section === 'lessons') return 'Curriculum and lessons'
  if (section === 'glossary') return 'Glossary'
  return section === 'frameworks' ? 'Frameworks' : 'Other'
}

export function summarizePageViews(rows: readonly PageViewRow[], fromKey: string, toKey: string, todayKey: string): PageViews {
  const count = (map: Map<string, ViewCount>, name: string, row: PageViewRow) => {
    const entry = map.get(name) ?? { name, views: 0, landings: 0 }
    entry.views += row.views
    entry.landings += row.landings
    map.set(name, entry)
  }
  const [all, days, pages, groups, sources] = Array.from({ length: 5 }, () => new Map<string, ViewCount>())
  for (const row of rows) {
    count(all, 'all', row)
    count(days, row.view_date, row)
    count(pages, row.path, row)
    count(groups, groupOf(row.path), row)
    if (row.landings > 0) count(sources, row.source, row)
  }
  const daily: PageViews['daily'] = []
  // A day before the first one counted is unknown, not zero.
  const firstKey = [...days.keys()].sort()[0] ?? fromKey
  for (let at = Date.parse(firstKey); at <= Date.parse(toKey); at += DAY_MS) {
    const date = new Date(at).toISOString().slice(0, 10)
    const day = days.get(date)
    daily.push({ date, label: date, views: day?.views ?? 0, landings: day?.landings ?? 0, inProgress: date === todayKey })
  }
  const byViews = (a: ViewCount, b: ViewCount) => b.views - a.views || a.name.localeCompare(b.name)
  return {
    total: all.get('all') ?? { name: 'all', views: 0, landings: 0 },
    daily,
    pages: [...pages.values()].sort(byViews).slice(0, TOP_PAGES),
    groups: GROUPS.map((name) => groups.get(name) ?? { name, views: 0, landings: 0 }),
    sources: [...sources.values()].sort((a, b) => b.landings - a.landings || a.name.localeCompare(b.name)),
  }
}

export async function loadPageViews(
  supabase: Client,
  range: { start: Date; end: Date; timeZone: string },
  now = new Date()
): Promise<Measured<PageViews>> {
  const fromKey = toDateKey(range.start, range.timeZone)
  const toKey = toDateKey(range.end, range.timeZone)
  const rows = await optionalRows<PageViewRow>((from, to) =>
    supabase
      .from('page_views')
      .select('view_date, path, source, views, landings')
      .gte('view_date', fromKey)
      .lte('view_date', toKey)
      .order('view_date')
      .order('path')
      .order('source')
      .range(from, to)
  )
  return rows === 'missing' ? rows : summarizePageViews(rows, fromKey, toKey, toDateKey(now, range.timeZone))
}
