import { getCapstoneDefinition } from '@/config/capstones'
import { TEST_CERTIFICATE_PREFIX } from '@/lib/certificates'
import { fetchAllRows } from '@/lib/db/pagination'
import { createServiceRoleClient } from '../supabase'
import { fetchCurriculumData } from '../lesson-loader'
import {
  buildLearnerSeries,
  buildLearningSeries,
  computeTrend,
  mergeSeries,
  previousRange,
  resolveRange,
} from './dashboard-aggregation'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { cacheWithMaxAge } from './bounded-cache'
import { readCount } from './count-rows'
import { fetchActiveUsers } from './analytics-rpc'
import { buildLearnerFunnel, courseCompletionPct, loadLearnerMilestones, startedLearnersIn } from './learner-funnel'
import type { LearnerMilestones } from './learner-funnel'
import {
  buildAttentionItems,
  databaseHealth,
  emailHealth,
  loadOpsSignals,
  notificationsHealth,
  queueHealth,
  schedulerHealth,
  type HealthResult,
  type OpsSignals,
} from './ops-signals'
import type {
  AdminAttentionItem,
  AdminDashboardData,
  AdminDashboardKpis,
  AdminDateRange,
  AdminDateRangeKey,
  AdminFunnelStage,
  AdminRecentActivityItem,
  AdminSystemSnapshotItem,
  AdminTimeSeriesPoint,
} from './types'

/**
 * Dashboard / Operations Center data service (Phase 2).
 * Optimized with SQL-side RPC aggregations, bounded range queries, and tagged caching.
 */
export class DashboardService {
  /**
   * The complete dashboard payload for a date range, composed from the independent
   * section loaders below. Each section degrades on its own: a failing section comes back
   * empty and sets `failed`, and the rest of the page still renders live numbers.
   */
  public static async getDashboardData(
    rangeKey: AdminDateRangeKey = '30d',
    from?: string | null,
    to?: string | null
  ): Promise<AdminDashboardData> {
    const [kpis, started, series, funnel, attention, recentActivity, systemSnapshot] = await Promise.all([
      loadDashboardKpis(rangeKey, from, to),
      loadDashboardStartedLearners(rangeKey, from, to),
      loadDashboardSeries(rangeKey, from, to),
      loadDashboardFunnel(),
      loadDashboardAttention(),
      loadDashboardRecentActivity(),
      loadDashboardSystemSnapshot(),
    ])

    const failed = [kpis, started, series, funnel, attention, recentActivity, systemSnapshot].some((slice) => slice.failed)

    return {
      range: kpis.range,
      kpis: {
        ...kpis.kpis,
        startedLearners: started.startedLearners,
        trends: { ...kpis.kpis.trends, startedLearners: started.startedLearnersTrend },
      },
      attention: attention.attention,
      series: series.series,
      funnel: funnel.funnel,
      recentActivity: recentActivity.recentActivity,
      systemSnapshot: systemSnapshot.systemSnapshot,
      ...(failed ? { failed: true } : {}),
    }
  }
}

/* ─── Independent dashboard section loaders ──────────────────────────────────
 *
 * Each loader fetches one section of the overview page, so the page can stream them
 * behind separate Suspense boundaries. Every loader:
 *   - uses the service-role client only (never cookies() or headers(), which
 *     unstable_cache forbids);
 *   - is cached for 90s under the `admin-dashboard` tag, keyed by the range inputs it
 *     actually depends on;
 *   - never throws: a failure returns that section's empty fallback with `failed: true`.
 *     The cached function throws on failure, and unstable_cache does not store a
 *     rejection, so a failed load is retried on the next request instead of being
 *     served for 90s. `cacheWithMaxAge` (./bounded-cache) keeps that true once an entry
 *     is stale: the read waits for the recompute rather than taking the old value, so
 *     its failure lands here and nothing older than the 90s window is served. Helpers inside a computation must not swallow errors into
 *     normal-looking values (0, false), or a degraded result would be cached as healthy.
 *     A computation with a usable partial result throws `DegradedSliceError` carrying
 *     it, so the page shows the partial data with `failed: true`, uncached.
 */

const DASHBOARD_CACHE_SECONDS = 90
const RECENT_ACTIVITY_LIMIT = 12
const RANGE_KEYS: ReadonlySet<AdminDateRangeKey> = new Set(['today', '7d', '30d', '90d', 'custom'])

export interface DashboardKpisSlice {
  range: AdminDateRange
  kpis: AdminDashboardKpis
  failed: boolean
}
/** The "started learning" card: people with at least one completed lesson, and their growth in the range. */
export interface DashboardStartedLearnersSlice {
  startedLearners: number
  startedLearnersTrend: number | null
  failed: boolean
}
export interface DashboardSeriesSlice {
  series: AdminTimeSeriesPoint[]
  failed: boolean
}
export interface DashboardFunnelSlice {
  funnel: AdminFunnelStage[]
  failed: boolean
}
export interface DashboardAttentionSlice {
  attention: AdminAttentionItem[]
  failed: boolean
}
export interface DashboardRecentActivitySlice {
  recentActivity: AdminRecentActivityItem[]
  failed: boolean
}
export interface DashboardSystemSnapshotSlice {
  systemSnapshot: AdminSystemSnapshotItem[]
  failed: boolean
}

/** Resolves the dashboard window, falling back to the last 30 days on bad input. Never throws. */
export function resolveDashboardRange(
  rangeKey: AdminDateRangeKey = '30d',
  from?: string | null,
  to?: string | null
): AdminDateRange {
  try {
    return resolveRange(rangeKey, from, to)
  } catch (rangeErr) {
    console.warn('[DashboardService] resolveRange fallback:', rangeErr)
    return resolveRange('30d')
  }
}

/**
 * unstable_cache JSON-serializes its result, so the range's Date fields come back as ISO
 * strings on a cache hit. Rebuild them so callers always get real Date instances.
 */
export function reviveDashboardRange(range: AdminDateRange): AdminDateRange {
  return { ...range, start: new Date(range.start), end: new Date(range.end) }
}

/**
 * Cache-key parts for a range. Presets ignore from/to, so they are dropped from the key
 * to share one entry; an unknown key resolves exactly like 'custom'.
 */
function rangeKeyParts(rangeKey: AdminDateRangeKey, from?: string | null, to?: string | null): string[] {
  const key: AdminDateRangeKey = RANGE_KEYS.has(rangeKey) ? rangeKey : 'custom'
  return key === 'custom' ? [key, from ?? '', to ?? ''] : [key]
}

/**
 * Thrown from a computation whose result is usable but known to be degraded. It still
 * rejects the cached function (so nothing is cached), and `loadSlice` serves `partial`
 * with `failed: true` instead of the empty fallback.
 */
export class DegradedSliceError<T> extends Error {
  constructor(
    message: string,
    readonly partial: T
  ) {
    super(message)
    this.name = 'DegradedSliceError'
  }
}

async function loadSlice<T extends object>(
  name: string,
  keyParts: string[],
  compute: () => Promise<T>,
  fallback: () => T,
  revive: (value: T) => T = (value) => value
): Promise<T & { failed: boolean }> {
  try {
    const cached = cacheWithMaxAge(compute, ['admin-dashboard', name, ...keyParts], {
      revalidate: DASHBOARD_CACHE_SECONDS,
      tags: [ADMIN_CACHE_TAGS.dashboard],
    })
    return { ...revive(await cached()), failed: false }
  } catch (err) {
    console.warn(`[DashboardService] ${name} loader failed:`, err)
    if (err instanceof DegradedSliceError) return { ...(err.partial as T), failed: true }
    return { ...fallback(), failed: true }
  }
}

/** A section derived from the learner milestones, which carry their own cache entry. */
async function fromMilestones<T extends object>(
  name: string,
  derive: (milestones: LearnerMilestones) => T,
  fallback: T
): Promise<T & { failed: boolean }> {
  try {
    return { ...derive(await loadLearnerMilestones()), failed: false }
  } catch (err) {
    console.warn(`[DashboardService] ${name} loader failed:`, err)
    return { ...fallback, failed: true }
  }
}

/** The range and the window it is compared with, as query bounds. */
function rangeIsos(range: AdminDateRange) {
  const previous = previousRange(range)
  return {
    startIso: range.start.toISOString(),
    endIso: range.end.toISOString(),
    prevStartIso: previous.start.toISOString(),
    prevEndIso: previous.end.toISOString(),
  }
}

/** XP handed out. A progress reset is stored as a negative amount and is not "earned". */
const earnedXp = (rows: Array<{ xp_amount: number }>): number =>
  rows.reduce((sum, row) => sum + Math.max(0, row.xp_amount || 0), 0)

const TEST_CERTIFICATE_PATTERN = `${TEST_CERTIFICATE_PREFIX}%`

function distinctUserCount(rows: Array<{ user_id: string | null }>): number {
  return new Set(rows.map((r) => r.user_id).filter((id): id is string => Boolean(id))).size
}

const EMPTY_KPIS: AdminDashboardKpis = {
  totalUsers: 0,
  activeLearners: 0,
  newUsers: 0,
  startedLearners: 0,
  lessonsCompleted: 0,
  courseCompletionPct: 0,
  xpEarned: 0,
  certificatesIssued: 0,
  trends: {
    totalUsers: null,
    activeLearners: null,
    newUsers: null,
    startedLearners: null,
    lessonsCompleted: null,
    courseCompletionPct: null,
    xpEarned: null,
    certificatesIssued: null,
  },
}

/**
 * KPI grid values and prior-period trends for the range. Also returns the resolved range.
 * `startedLearners` and its trend are always 0/null here: that card comes from
 * `loadDashboardStartedLearners`.
 */
export function loadDashboardKpis(
  rangeKey: AdminDateRangeKey = '30d',
  from?: string | null,
  to?: string | null
): Promise<DashboardKpisSlice> {
  return loadSlice(
    'kpis',
    rangeKeyParts(rangeKey, from, to),
    () => computeKpis(rangeKey, from, to),
    () => ({ range: resolveDashboardRange(rangeKey, from, to), kpis: EMPTY_KPIS }),
    (value) => ({ ...value, range: reviveDashboardRange(value.range) })
  )
}

/** People who completed at least one lesson: the total since launch and its growth in the range. */
export function loadDashboardStartedLearners(
  rangeKey: AdminDateRangeKey = '30d',
  from?: string | null,
  to?: string | null
): Promise<DashboardStartedLearnersSlice> {
  return fromMilestones(
    'started-learners',
    (milestones) => startedLearnersIn(milestones, resolveDashboardRange(rangeKey, from, to)),
    { startedLearners: 0, startedLearnersTrend: null }
  )
}

/** Daily learner and learning time series for the two dashboard charts. */
export function loadDashboardSeries(
  rangeKey: AdminDateRangeKey = '30d',
  from?: string | null,
  to?: string | null
): Promise<DashboardSeriesSlice> {
  return loadSlice('series', rangeKeyParts(rangeKey, from, to), () => computeSeries(rangeKey, from, to), () => ({
    series: [],
  }))
}

/** The learner funnel since launch, the same one analytics shows. Not range-scoped. */
export function loadDashboardFunnel(): Promise<DashboardFunnelSlice> {
  return fromMilestones('funnel', (milestones) => ({ funnel: buildLearnerFunnel(milestones) }), { funnel: [] })
}

/**
 * What needs a person right now: the same rows and counts as the header bell. Not
 * range-scoped. Not wrapped in `loadSlice`, because the signals carry their own 30s cache.
 */
export async function loadDashboardAttention(): Promise<DashboardAttentionSlice> {
  const signals = await loadOpsSignals()
  return { attention: buildAttentionItems(signals), failed: signals.partial }
}

/** The latest activity across certificates, signups, lessons and capstones. Not range-scoped. */
export function loadDashboardRecentActivity(): Promise<DashboardRecentActivitySlice> {
  return loadSlice('recent-activity', [String(RECENT_ACTIVITY_LIMIT)], computeRecentActivity, () => ({
    recentActivity: [],
  }))
}

/** Service status tiles, from the same rules as the System page. Not range-scoped. */
export async function loadDashboardSystemSnapshot(): Promise<DashboardSystemSnapshotSlice> {
  const [authAvailable, signals] = await Promise.all([probeAuthAvailable(), loadOpsSignals()])
  return { systemSnapshot: buildSystemSnapshot(signals, authAvailable), failed: false }
}

/* ─── Section computations (run inside unstable_cache; may throw) ──────────── */

async function computeKpis(
  rangeKey: AdminDateRangeKey,
  from?: string | null,
  to?: string | null
): Promise<Omit<DashboardKpisSlice, 'failed'>> {
  const range = resolveDashboardRange(rangeKey, from, to)
  const { startIso, endIso, prevStartIso, prevEndIso } = rangeIsos(range)
  const supabase = createServiceRoleClient()

  const [
    totalUsersRes,
    newUsersRes,
    newUsersPreviousRes,
    xpCurrent,
    xpPrevious,
    lessonsRes,
    lessonsPreviousRes,
    certsRes,
    certsPreviousRes,
    milestones,
  ] = await Promise.all([
    supabase.from('users').select('id', { count: 'exact', head: true }),
    supabase.from('users').select('id', { count: 'exact', head: true }).gte('created_at', startIso).lte('created_at', endIso),
    supabase.from('users').select('id', { count: 'exact', head: true }).gte('created_at', prevStartIso).lte('created_at', prevEndIso),
    // XP sums and distinct active-user sets: a capped page here would be confidently
    // wrong above the cap, so these page to completion. F-COR-4. Ordered by the range
    // column and then the primary key, so pages cannot overlap or skip rows.
    fetchAllRows<{ user_id: string | null; xp_amount: number }>((f, t) =>
      supabase
        .from('xp_events')
        .select('user_id, xp_amount')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .order('created_at')
        .order('id')
        .range(f, t)
    ),
    fetchAllRows<{ user_id: string | null; xp_amount: number }>((f, t) =>
      supabase
        .from('xp_events')
        .select('user_id, xp_amount')
        .gte('created_at', prevStartIso)
        .lte('created_at', prevEndIso)
        .order('created_at')
        .order('id')
        .range(f, t)
    ),
    // user_lesson_progress has no `id` column (its key is user_id + lesson_id).
    supabase
      .from('user_lesson_progress')
      .select('user_id', { count: 'exact', head: true })
      .eq('status', 'completed')
      .gte('completed_at', startIso)
      .lte('completed_at', endIso),
    supabase
      .from('user_lesson_progress')
      .select('user_id', { count: 'exact', head: true })
      .eq('status', 'completed')
      .gte('completed_at', prevStartIso)
      .lte('completed_at', prevEndIso),
    supabase
      .from('certificates')
      .select('id', { count: 'exact', head: true })
      .not('certificate_code', 'like', TEST_CERTIFICATE_PATTERN)
      .gte('issued_at', startIso)
      .lte('issued_at', endIso),
    supabase
      .from('certificates')
      .select('id', { count: 'exact', head: true })
      .not('certificate_code', 'like', TEST_CERTIFICATE_PATTERN)
      .gte('issued_at', prevStartIso)
      .lte('issued_at', prevEndIso),
    loadLearnerMilestones(),
  ])

  const totalUsers = readCount(totalUsersRes, 'users total')
  const newUsers = readCount(newUsersRes, 'users in range')
  const newUsersPrevious = readCount(newUsersPreviousRes, 'users in previous range')
  const lessonsCompleted = readCount(lessonsRes, 'lessons in range')
  const lessonsPrevious = readCount(lessonsPreviousRes, 'lessons in previous range')
  const certificatesIssued = readCount(certsRes, 'certificates in range')
  const certificatesPrevious = readCount(certsPreviousRes, 'certificates in previous range')

  const activeLearners = distinctUserCount(xpCurrent)
  const activeLearnersPrevious = distinctUserCount(xpPrevious)
  const xpEarned = earnedXp(xpCurrent)
  const xpEarnedPrevious = earnedXp(xpPrevious)

  return {
    range,
    kpis: {
      totalUsers,
      activeLearners,
      newUsers,
      startedLearners: 0,
      lessonsCompleted,
      courseCompletionPct: courseCompletionPct(milestones),
      xpEarned,
      certificatesIssued,
      trends: {
        totalUsers: computeTrend(totalUsers, totalUsers - newUsers),
        activeLearners: computeTrend(activeLearners, activeLearnersPrevious),
        newUsers: computeTrend(newUsers, newUsersPrevious),
        startedLearners: null,
        lessonsCompleted: computeTrend(lessonsCompleted, lessonsPrevious),
        courseCompletionPct: null,
        xpEarned: computeTrend(xpEarned, xpEarnedPrevious),
        certificatesIssued: computeTrend(certificatesIssued, certificatesPrevious),
      },
    },
  }
}

async function computeSeries(
  rangeKey: AdminDateRangeKey,
  from?: string | null,
  to?: string | null
): Promise<Omit<DashboardSeriesSlice, 'failed'>> {
  const range = resolveDashboardRange(rangeKey, from, to)
  const { startIso, endIso } = rangeIsos(range)
  const supabase = createServiceRoleClient()

  // Each paged read is ordered by its range column, then its primary key (see computeKpis).
  const [newUsers, xpCurrent, activeUsers, lessons, answers, capstones] = await Promise.all([
    fetchAllRows<{ id: string; created_at: string }>((f, t) =>
      supabase
        .from('users')
        .select('id, created_at')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .order('created_at')
        .order('id')
        .range(f, t)
    ),
    fetchAllRows<{ user_id: string | null; xp_amount: number; created_at: string }>((f, t) =>
      supabase
        .from('xp_events')
        .select('user_id, xp_amount, created_at')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .order('created_at')
        .order('id')
        .range(f, t)
    ),
    // The "active before the window" set that splits new from returning learners. The RPC
    // returns only users with XP in the range, which are the only ones buildLearnerSeries
    // looks up, so this matches the old scan of every xp_event before the range.
    fetchActiveUsers(supabase, startIso, endIso),
    fetchAllRows<{ user_id: string; completed_at: string | null }>((f, t) =>
      supabase
        .from('user_lesson_progress')
        .select('user_id, completed_at')
        .eq('status', 'completed')
        .gte('completed_at', startIso)
        .lte('completed_at', endIso)
        .order('completed_at')
        .order('user_id')
        .order('lesson_id')
        .range(f, t)
    ),
    fetchAllRows<{ id: string; user_id: string | null; attempted_at: string }>((f, t) =>
      supabase
        .from('quiz_attempts')
        .select('id, user_id, attempted_at')
        .gte('attempted_at', startIso)
        .lte('attempted_at', endIso)
        .order('attempted_at')
        .order('id')
        .range(f, t)
    ),
    fetchAllRows<{ user_id: string | null; submitted_at: string | null }>((f, t) =>
      supabase
        .from('capstone_submissions')
        .select('user_id, submitted_at')
        // Saving a draft also sets submitted_at.
        .neq('status', 'draft')
        .gte('submitted_at', startIso)
        .lte('submitted_at', endIso)
        .order('submitted_at')
        .order('id')
        .range(f, t)
    ),
  ])
  if (!activeUsers) throw new Error('admin_active_users RPC failed')

  const learnerSeries = buildLearnerSeries({
    range,
    newUsers,
    xpEvents: xpCurrent.filter((e): e is { user_id: string; xp_amount: number; created_at: string } => e.user_id !== null),
    usersActiveBeforeWindow: activeUsers.activeBefore,
  })
  const learningSeries = buildLearningSeries({
    range,
    lessonsCompleted: lessons.filter((l): l is { user_id: string; completed_at: string } => l.completed_at !== null),
    answers,
    capstonesSubmitted: capstones.filter((c): c is { user_id: string; submitted_at: string } => c.submitted_at !== null),
  })

  return { series: mergeSeries(learnerSeries, learningSeries) }
}

async function computeRecentActivity(): Promise<Omit<DashboardRecentActivitySlice, 'failed'>> {
  const supabase = createServiceRoleClient()
  const limit = RECENT_ACTIVITY_LIMIT
  const results: AdminRecentActivityItem[] = []

  const [certRes, regRes, lessonRes, capRes, curriculumData] = await Promise.all([
    supabase
      .from('certificates')
      .select('id, user_id, learner_name, issued_at, certificate_code')
      .not('certificate_code', 'like', TEST_CERTIFICATE_PATTERN)
      .order('issued_at', { ascending: false })
      .limit(limit),
    supabase.from('users').select('id, name, email, created_at').order('created_at', { ascending: false }).limit(limit),
    supabase
      .from('user_lesson_progress')
      .select('user_id, lesson_id, completed_at')
      .eq('status', 'completed')
      .not('completed_at', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(limit),
    supabase
      .from('capstone_submissions')
      .select('id, user_id, module_slug, submitted_at')
      .neq('status', 'draft')
      .order('submitted_at', { ascending: false })
      .limit(limit),
    fetchCurriculumData().catch((curriculumErr) => {
      console.warn('[DashboardService] recent activity curriculum load failed:', curriculumErr)
      return null
    }),
  ])

  for (const [res, label] of [
    [certRes, 'recent certificates'],
    [regRes, 'recent signups'],
    [lessonRes, 'recent lessons'],
    [capRes, 'recent capstones'],
  ] as const) {
    if (res.error) throw new Error(`${label}: ${res.error.message}`)
  }

  const lessonTitleMap = new Map<string, string>()
  if (curriculumData?.lessons) {
    for (const lesson of curriculumData.lessons) {
      lessonTitleMap.set(lesson.id, lesson.title || lesson.slug || lesson.id)
    }
  }

  for (const row of (certRes.data || []) as unknown as Array<{ id: string; user_id: string; learner_name: string; issued_at: string; certificate_code: string }>) {
    results.push({
      id: `cert-${row.id}`,
      userId: row.user_id,
      userName: row.learner_name || 'Learner',
      activity: 'earned a certificate',
      entity: row.certificate_code,
      href: '/admin/achievements/certificates',
      timestamp: row.issued_at,
    })
  }

  for (const row of (regRes.data || []) as unknown as Array<{ id: string; name: string | null; email: string; created_at: string }>) {
    results.push({
      id: `reg-${row.id}`,
      userId: row.id,
      userName: row.name || row.email.split('@')[0] || 'New learner',
      activity: 'registered',
      entity: 'new learner account',
      href: `/admin/users?userId=${row.id}`,
      timestamp: row.created_at,
    })
  }

  const lessonRowsTyped = (lessonRes.data || []) as unknown as Array<{ user_id: string; lesson_id: string; completed_at: string }>
  const activityUserIds = new Set(lessonRowsTyped.map((r) => r.user_id))
  const capRowsTyped = (capRes.data || []) as unknown as Array<{ id: string; user_id: string; module_slug: string; submitted_at: string }>
  for (const row of capRowsTyped) activityUserIds.add(row.user_id)

  // One batched name lookup for every lesson/capstone actor (no per-row query).
  const nameMap = new Map<string, string>()
  if (activityUserIds.size > 0) {
    const { data: nameRows, error: nameError } = await supabase.from('users').select('id, name, email').in('id', [...activityUserIds])
    if (nameError) throw new Error(`recent activity names: ${nameError.message}`)
    for (const row of (nameRows || []) as unknown as Array<{ id: string; name: string | null; email: string }>) {
      nameMap.set(row.id, row.name || row.email.split('@')[0] || 'Learner')
    }
  }

  for (const row of lessonRowsTyped) {
    results.push({
      id: `lesson-${row.user_id}-${row.lesson_id}`,
      userId: row.user_id,
      userName: nameMap.get(row.user_id) || 'Learner',
      activity: 'completed a lesson',
      entity: lessonTitleMap.get(row.lesson_id) || row.lesson_id,
      href: `/admin/users?userId=${row.user_id}`,
      timestamp: row.completed_at,
    })
  }

  for (const row of capRowsTyped) {
    results.push({
      id: `cap-${row.id}`,
      userId: row.user_id,
      userName: nameMap.get(row.user_id) || 'Learner',
      activity: 'submitted a capstone',
      entity: getCapstoneDefinition(row.module_slug)?.title ?? row.module_slug,
      href: `/admin/users?userId=${row.user_id}`,
      timestamp: row.submitted_at,
    })
  }

  const recentActivity = results
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit)

  // Without the curriculum the lesson rows above carry raw lesson ids as titles: still
  // worth showing, but never cached as a healthy result.
  if (!curriculumData?.lessons && lessonRowsTyped.length > 0) {
    throw new DegradedSliceError('curriculum unavailable', { recentActivity })
  }
  return { recentActivity }
}

/**
 * A one-row Auth admin call: true when the Auth API answers without an error. Never throws.
 */
async function probeAuthAvailable(): Promise<boolean> {
  try {
    const { error } = await createServiceRoleClient().auth.admin.listUsers({ page: 1, perPage: 1 })
    return !error
  } catch {
    return false
  }
}

/** The status tiles, from the same rules as the System page. */
function buildSystemSnapshot(signals: OpsSignals, authAvailable: boolean): AdminSystemSnapshotItem[] {
  const tile = (id: string, label: string, health: HealthResult, href: string): AdminSystemSnapshotItem => ({
    id,
    label,
    ...health,
    lastChecked: signals.checkedAt,
    href,
  })
  const auth: HealthResult = authAvailable
    ? { status: 'healthy', summary: 'Reachable' }
    : { status: 'degraded', summary: 'Not reachable' }
  return [
    tile('database', 'Database', databaseHealth(signals), '/admin/system'),
    tile('auth', 'Sign-in', auth, '/admin/system'),
    tile('email', 'Email', emailHealth(signals), '/admin/communications?tab=email'),
    tile('queue', 'Email queue', queueHealth(signals), '/admin/communications?tab=queue'),
    tile('notifications', 'In-app notifications', notificationsHealth(signals), '/admin/communications?tab=in-app'),
    tile('scheduler', 'Scheduler', schedulerHealth(signals), '/admin/system'),
  ]
}
