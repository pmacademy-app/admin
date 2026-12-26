/** Server reads for the Page views, Journey and Clicks tabs. */
import { fetchAllRows, type PageResult } from '@/lib/db/pagination'
import type { createServiceRoleClient } from '@/lib/supabase'
import { computeActivationFunnel, type BaselineProgressRow, type BaselineUserRow } from './baseline-aggregation'
import { dateKeyReader, parseLocalDateKey, toDateKey } from './dashboard-aggregation'
import { optionalRows, type Measured, type PageViewRow } from './measurement'
import { isMissingTableError } from './ops-signals'
import { fetchRowsByPerson } from './rows-by-person'
import type { AdminTrafficData, ClickRow, Counted, JourneyData, JourneyDay } from './traffic'
import type { AdminDateRange } from './types'

type Client = ReturnType<typeof createServiceRoleClient>

export type TrafficTab = 'page-views' | 'journey' | 'clicks'

async function firstDayOf(supabase: Client, table: 'page_views' | 'click_counts', column: string): Promise<Measured<string | null>> {
  const { data, error } = await supabase.from(table).select(column).order(column).limit(1).maybeSingle()
  if (isMissingTableError(error)) return 'missing'
  if (error) throw new Error(error.message)
  return ((data as Record<string, string> | null)?.[column] as string | undefined) ?? null
}

// shortcut: every row of the range goes to the browser, which filters and groups it. Add up in
// SQL instead once a range passes a few tens of thousands of rows (the cache holds 2 MB).
const pageViewRows = (supabase: Client, fromKey: string, toKey: string) =>
  optionalRows<PageViewRow>((from, to) =>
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

const clickRows = (supabase: Client, fromKey: string, toKey: string) =>
  optionalRows<ClickRow>((from, to) =>
    supabase
      .from('click_counts')
      .select('click_date, path, target, kind, clicks')
      .gte('click_date', fromKey)
      .lte('click_date', toKey)
      .order('click_date')
      .order('path')
      .order('target')
      .order('kind')
      .range(from, to)
  )

export type JourneyUser = Pick<BaselineUserRow, 'id' | 'created_at' | 'onboarding_completed'> & {
  tour_status?: string | null
  tour_step?: number | null
}

/**
 * Sign-ups per day with how far each day's people have got, counted by the Activation funnel's
 * own function. `tourFrom` is the first day a tour was saved: someone who signed up before it
 * and has nothing saved is "not recorded", not "not opened".
 * shortcut: a replayed tour gets a new date, so this day can move later; save a fixed start if it does.
 */
export function journeyDays(
  users: readonly JourneyUser[],
  progress: ReadonlyArray<Pick<BaselineProgressRow, 'user_id' | 'status'>>,
  tourFrom: string | null
): JourneyDay[] {
  const dayOf = dateKeyReader()
  const days = new Map<string, { users: JourneyUser[]; progress: typeof progress[number][] }>()
  const dayByUser = new Map<string, string>()
  for (const user of users) {
    const date = dayOf(user.created_at)
    dayByUser.set(user.id, date)
    const day = days.get(date) ?? { users: [], progress: [] }
    day.users.push(user)
    days.set(date, day)
  }
  for (const row of progress) {
    const date = dayByUser.get(row.user_id)
    if (date) days.get(date)!.progress.push(row)
  }

  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => {
    const funnel = computeActivationFunnel(day.users as BaselineUserRow[], day.progress as BaselineProgressRow[])
    const tour = { finished: 0, skipped: 0, opened: 0, notOpened: 0, notRecorded: 0 }
    const skippedAt: Record<number, number> = {}
    for (const { tour_status, tour_step } of day.users) {
      if (tour_status === 'finished') tour.finished += 1
      else if (tour_status === 'opened') tour.opened += 1
      else if (tour_status === 'skipped') {
        tour.skipped += 1
        skippedAt[tour_step ?? 0] = (skippedAt[tour_step ?? 0] ?? 0) + 1
      } else if (tourFrom !== null && date >= tourFrom) tour.notOpened += 1
      else tour.notRecorded += 1
    }
    return {
      date,
      signedUp: funnel.registered,
      onboarded: funnel.onboardingCompleted,
      opened: funnel.everOpenedLesson,
      finished: funnel.everCompletedLesson,
      tour,
      skippedAt,
    }
  })
}

/** The tour columns may not be applied yet. */
const isMissingColumn = (error: { code?: string; message?: string } | null) =>
  Boolean(error) && (error!.code === '42703' || error!.code === 'PGRST204' || /column .* does not exist/i.test(error!.message ?? ''))

async function signUps(supabase: Client, range: AdminDateRange): Promise<{ users: JourneyUser[]; tourFrom: string | null }> {
  const read = (columns: string, onError: (error: unknown) => void) =>
    fetchAllRows<JourneyUser>(async (from, to) => {
      const page = await supabase
        .from('users')
        .select(columns)
        .gte('created_at', range.start.toISOString())
        .lte('created_at', range.end.toISOString())
        .order('id')
        .range(from, to)
      onError(page.error)
      return page as unknown as PageResult<JourneyUser>
    })

  const BASE = 'id, created_at, onboarding_completed'
  let missing = false
  try {
    const users = await read(`${BASE}, tour_status, tour_step`, (error) => {
      missing = isMissingColumn(error as { code?: string; message?: string } | null)
    })
    const first = await supabase.from('users').select('tour_at').gte('tour_at', '2020-01-01').order('tour_at').limit(1).maybeSingle()
    if (first.error) throw new Error(first.error.message)
    const tourAt = (first.data as { tour_at: string } | null)?.tour_at
    return { users, tourFrom: tourAt ? toDateKey(new Date(tourAt)) : null }
  } catch (err) {
    if (!missing) throw err
    return { users: await read(BASE, () => {}), tourFrom: null }
  }
}

async function loadJourney(supabase: Client, range: AdminDateRange, firstViewDay: Measured<string | null>, fromKey: string, toKey: string): Promise<JourneyData> {
  const [{ users, tourFrom }, progress, rows] = await Promise.all([
    signUps(supabase, range),
    fetchRowsByPerson<{ status: string }>(supabase, { table: 'user_lesson_progress', columns: ['lesson_id', 'status'] }),
    firstViewDay === 'missing' ? ('missing' as const) : pageViewRows(supabase, fromKey, toKey),
  ])
  let views: JourneyData['views'] = 'missing'
  if (rows !== 'missing') {
    const byDay = new Map<string, { date: string; landings: number; signupViews: number }>()
    for (const row of rows) {
      const day = byDay.get(row.view_date) ?? { date: row.view_date, landings: 0, signupViews: 0 }
      day.landings += row.landings
      if (row.path === '/signup') day.signupViews += row.views
      byDay.set(row.view_date, day)
    }
    views = [...byDay.values()]
  }
  return {
    days: journeyDays(users, progress, tourFrom),
    views,
    firstViewDay: firstViewDay === 'missing' ? null : firstViewDay,
  }
}

/** `all` starts at the first day the tab has data for, so it is resolved here and not by the caller. */
export async function loadTraffic(
  supabase: Client,
  tab: TrafficTab,
  asked: AdminDateRange,
  now = new Date()
): Promise<{ range: AdminDateRange; traffic: AdminTrafficData }> {
  const today = toDateKey(now, asked.timeZone)
  const firstDay =
    tab === 'clicks' ? await firstDayOf(supabase, 'click_counts', 'click_date') : await firstDayOf(supabase, 'page_views', 'view_date')

  let range = asked
  if (asked.key === 'all') {
    const days = firstDay && firstDay !== 'missing' ? [firstDay] : []
    if (tab === 'journey') {
      const first = await supabase.from('users').select('created_at').order('created_at').limit(1).maybeSingle()
      if (first.error) throw new Error(first.error.message)
      if (first.data) days.push(toDateKey(new Date(first.data.created_at), asked.timeZone))
    }
    range = { ...asked, start: parseLocalDateKey(days.sort()[0] ?? today, asked.timeZone), end: now }
  }

  const from = toDateKey(range.start, range.timeZone)
  const to = toDateKey(range.end, range.timeZone)
  const traffic: AdminTrafficData = { from, to, today }

  if (tab === 'journey') {
    traffic.journey = await loadJourney(supabase, range, firstDay, from, to)
  } else {
    const rows = firstDay === 'missing' ? firstDay : await (tab === 'clicks' ? clickRows : pageViewRows)(supabase, from, to)
    const counted = rows === 'missing' || firstDay === 'missing' ? ('missing' as const) : { firstDay, rows }
    if (tab === 'clicks') traffic.clicks = counted as Measured<Counted<ClickRow>>
    else traffic.pageViews = counted as Measured<Counted<PageViewRow>>
  }
  return { range, traffic }
}
