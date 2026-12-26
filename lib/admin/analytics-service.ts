import { createServiceRoleClient } from '../supabase'
import { fetchCurriculumData } from '../lesson-loader'
import { computeTrend, mergeSeries, resolveRange } from './dashboard-aggregation'
import { loadTraffic, type TrafficTab } from './traffic-service'
import { LEVEL_LABELS, buildLevelDistribution, computeModuleCompletionPct } from './analytics-aggregation'
import {
  fetchActiveUsers,
  fetchFlashcardStats,
  fetchLessonCompletionStats,
  fetchUserStats,
  moduleDropOffsFromStats,
  streakDistributionFromStats,
  type AdminModuleDef,
} from './analytics-rpc'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { cacheWithMaxAge } from './bounded-cache'
import { readCount } from './count-rows'
import { loadLearnerStates } from './learner-states'
import { loadLessonStops, loadWeeklyTotals } from './measurement'
import { loadSignupSources } from './signup-sources'
import { getOrderedModuleSlugs } from './curriculum-aggregation'
import { CURRICULUM_MODULE_META } from './curriculum-meta'
import { buildLearnerFunnel, courseCompletionPct as completionPctOf, loadLearnerMilestones, startedLearnersIn } from './learner-funnel'
import { wherePublicCapstone } from './public-capstones'
import {
  loadAnswerActivity,
  loadCapstoneActivity,
  loadCertificateActivity,
  loadLessonActivity,
  loadSignUpActivity,
  loadXpActivity,
} from './range-activity'

import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '../supabase'
import type {
  AdminAnalyticsGrowthData,
  AdminAnalyticsTab,
  AdminAnalyticsWorkspaceData,
  AdminDateRange,
  AdminDateRangeKey,
  AdminExecutiveOverview,
  AdminLearnerDemographics,
  AdminLearningDeepAnalytics,
  AdminEngagementAnalytics,
  AdminOutcomesAnalytics,
} from './types'

/** How long a computed analytics workspace is served from the Next.js data cache. */
export const ANALYTICS_CACHE_SECONDS = 90

/**
 * idempotency_key prefixes of celebratable achievement notifications. Restated from
 * ACHIEVEMENT_CELEBRATION_KEY_PREFIXES (lib/notifications/in-app/achievement-celebrations.ts)
 * so analytics does not import the notification stack; analytics-growth.test.ts pins them.
 *
 * These count notification rows, not achievements. A capstone rejected and then published on
 * re-review has two rows (`capstone-reviewed-<id>` and `…-published`) and a re-granted Fellow has
 * one per grant: each counts as created, and the row retired when its sibling is claimed counts
 * as claimed too (same `celebrated_at`). So such an achievement is 2 created / 2 claimed, not 1 / 1.
 */
export const GROWTH_CELEBRATION_KEY_PREFIXES = [
  'certificate-generated-',
  'capstone-reviewed-',
  'fellow-granted-',
  'module-completed-',
] as const

const FELLOW_REQUEST_STATUSES = ['pending', 'approved', 'rejected'] as const

type HeadCountResult = { count: number | null; error: { message: string } | null }

/** All-zero growth payload, marked failed. */
export function emptyGrowthData(): AdminAnalyticsGrowthData {
  return {
    celebrations: { created: 0, claimed: 0 },
    referrals: { created: 0, signedUp: 0, activated: 0, rewarded: 0 },
    publicCapstonePages: 0,
    fellowRequests: { total: 0, pending: 0, approved: 0, rejected: 0 },
    failed: true,
  }
}

/**
 * Growth tab counts (C6). Head counts only (`count: 'exact', head: true`): no rows are
 * transferred. Bounded by [startIso, endIso] wherever the table has a timestamp; the public
 * capstone page count is current. Never throws: a failed count is 0 and `failed` is set.
 */
export async function fetchGrowthData(
  supabase: SupabaseClient<Database>,
  startIso: string,
  endIso: string
): Promise<AdminAnalyticsGrowthData> {
  const head = { count: 'exact' as const, head: true }
  const celebratableFilter = GROWTH_CELEBRATION_KEY_PREFIXES.map((p) => `idempotency_key.like.${p}%`).join(',')

  const queries: Array<PromiseLike<HeadCountResult>> = [
    // Celebratable achievement notifications created in range
    supabase
      .from('in_app_notifications')
      .select('id', head)
      .or(celebratableFilter)
      .gte('created_at', startIso)
      .lte('created_at', endIso),
    // Celebrations claimed in range
    supabase
      .from('in_app_notifications')
      .select('id', head)
      .gte('celebrated_at', startIso)
      .lte('celebrated_at', endIso),
    // Referrals created in range (referred_user_id is NOT NULL, so these are signups)
    supabase.from('referrals').select('id', head).gte('created_at', startIso).lte('created_at', endIso),
    // Referrals created in range that have since activated
    supabase
      .from('referrals')
      .select('id', head)
      .in('status', ['activated', 'rewarded'])
      .gte('created_at', startIso)
      .lte('created_at', endIso),
    // Referrals rewarded in range
    supabase.from('referrals').select('id', head).gte('rewarded_at', startIso).lte('rewarded_at', endIso),
    // Public capstone pages right now: the capstone is public, the owner's portfolio is public
    // and the owner has a username (the public page URL needs one).
    wherePublicCapstone(supabase.from('capstone_submissions').select('id, users!capstone_submissions_user_id_fkey!inner(id)', head))
      .eq('users.is_portfolio_public', true)
      .not('users.username', 'is', null),
    // Fellow requests in range, one count per status
    ...FELLOW_REQUEST_STATUSES.map((status) =>
      supabase
        .from('fellow_requests')
        .select('id', head)
        .eq('status', status)
        .gte('requested_at', startIso)
        .lte('requested_at', endIso)
    ),
  ]

  let failed = false
  const counts = await Promise.all(
    queries.map(async (query) => {
      try {
        return readCount(await query, 'growth')
      } catch (err) {
        failed = true
        console.error('[AnalyticsService] growth count failed:', err)
        return 0
      }
    })
  )

  const [celebrationsCreated, celebrationsClaimed, referralsCreated, referralsActivated, referralsRewarded, publicCapstonePages, pending, approved, rejected] = counts

  return {
    celebrations: { created: celebrationsCreated, claimed: celebrationsClaimed },
    referrals: {
      created: referralsCreated,
      signedUp: referralsCreated,
      activated: referralsActivated,
      rewarded: referralsRewarded,
    },
    publicCapstonePages,
    fellowRequests: { total: pending + approved + rejected, pending, approved, rejected },
    ...(failed ? { failed: true } : {}),
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** A measurement that could not be read is null: shown as unknown, the rest still loads. */
const orNull = <T>(read: Promise<T>): Promise<T | null> =>
  read.catch((err) => {
    console.error('[AnalyticsService] measurement read failed:', err)
    return null
  })

/**
 * People with XP in the last day, week and month up to now, whatever the range (DAU, WAU, MAU).
 * Null when one of them could not be read.
 */
async function fetchRecentlyActive(supabase: SupabaseClient<Database>, now: Date): Promise<{ dau: number; wau: number; mau: number } | null> {
  const [day, week, month] = await Promise.all(
    [1, 7, 30].map((days) => fetchActiveUsers(supabase, new Date(now.getTime() - days * DAY_MS).toISOString(), now.toISOString()))
  )
  return day && week && month ? { dau: day.active.size, wau: week.active.size, mau: month.active.size } : null
}

/**
 * People per level, level 1 first. Head counts, because no RPC knows all nine levels. Whoever
 * is on no higher level is on level 1. Null when a count failed.
 */
async function fetchLevelCounts(supabase: SupabaseClient<Database>): Promise<number[] | null> {
  const head = { count: 'exact' as const, head: true }
  const topLevel = LEVEL_LABELS[LEVEL_LABELS.length - 1].level
  const [everyone, ...higher] = await Promise.all([
    supabase.from('users').select('id', head),
    ...LEVEL_LABELS.slice(1).map(({ level }) => {
      const people = supabase.from('users').select('id', head)
      return level === topLevel ? people.gte('level', level) : people.eq('level', level)
    }),
  ])
  try {
    const counts = higher.map((result) => readCount(result, 'users on a level'))
    const firstLevel = readCount(everyone, 'users') - counts.reduce((sum, count) => sum + count, 0)
    return [Math.max(0, firstLevel), ...counts]
  } catch (err) {
    console.error('[AnalyticsService] level counts failed:', err)
    return null
  }
}

const ANALYTICS_RANGE_KEYS: ReadonlySet<string> = new Set<AdminDateRangeKey>(['today', '7d', '30d', '90d', 'custom'])
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export interface AnalyticsRangeInput {
  rangeKey: AdminDateRangeKey
  from: string | null
  to: string | null
}

/**
 * Reduces caller-supplied range inputs to ones that resolve without throwing and give a
 * bounded cache key, as the dashboard does (`resolveDashboardRange` / `rangeKeyParts`):
 * a preset drops from/to, and an unknown key or a custom range whose bounds are missing
 * or not `YYYY-MM-DD` dates falls back to the default 30 days.
 */
export function normalizeAnalyticsRange(
  rangeKey?: string | null,
  from?: string | null,
  to?: string | null
): AnalyticsRangeInput {
  const fallback: AnalyticsRangeInput = { rangeKey: '30d', from: null, to: null }
  if (rangeKey === 'all') return { rangeKey, from: null, to: null }
  if (!rangeKey || !ANALYTICS_RANGE_KEYS.has(rangeKey)) return fallback
  if (rangeKey !== 'custom') return { rangeKey: rangeKey as AdminDateRangeKey, from: null, to: null }
  if (typeof from !== 'string' || typeof to !== 'string' || !DATE_KEY_RE.test(from) || !DATE_KEY_RE.test(to)) {
    return fallback
  }
  try {
    const range = resolveRange('custom', from, to)
    if (Number.isNaN(range.start.getTime()) || Number.isNaN(range.end.getTime())) return fallback
  } catch {
    return fallback
  }
  return { rangeKey: 'custom', from, to }
}

/**
 * Thrown inside the cached function when a computed workspace is marked `failed`.
 * unstable_cache does not store a rejection, so a partial result is never served for the
 * next 90s; the caller unwraps it and returns the uncached payload for this request.
 * `cacheWithMaxAge` delivers the rejection on a stale entry as well, where unstable_cache
 * alone would swallow it and keep serving the last healthy workspace.
 */
class UncachedAnalyticsFailure extends Error {
  constructor(readonly data: AdminAnalyticsWorkspaceData) {
    super('analytics workspace computed with failed sections; not cached')
    this.name = 'UncachedAnalyticsFailure'
  }
}

/**
 * unstable_cache JSON-serializes its result, so on a cache hit the range's Date fields come
 * back as ISO strings. Rebuild them so callers always get real Date instances.
 */
export function reviveAnalyticsWorkspaceData(data: AdminAnalyticsWorkspaceData): AdminAnalyticsWorkspaceData {
  return { ...data, range: { ...data.range, start: new Date(data.range.start), end: new Date(data.range.end) } }
}

const isTrafficTab = (tab: AdminAnalyticsTab): tab is TrafficTab => tab === 'page-views' || tab === 'journey' || tab === 'clicks'

export class AnalyticsService {
  /**
   * Returns the analytics workspace, cached for 90s under the `admin-analytics` tag. A
   * result with `failed: true` is never cached, and a stale entry is recomputed before it
   * is returned (see ./bounded-cache).
   *
   * The key is the normalized range plus the tab for growth, learners and learning: only those
   * three change what is computed, so the others share one entry. The `tab` echoed in the
   * payload is set after the cache read, so it is always the tab that was asked for.
   *
   * The cached function uses the service-role client only; it must never read request
   * cookies or headers (next/headers), which unstable_cache forbids.
   */
  public static async getAnalyticsWorkspaceData(params?: {
    rangeKey?: AdminDateRangeKey
    from?: string | null
    to?: string | null
    tab?: AdminAnalyticsTab
  }): Promise<AdminAnalyticsWorkspaceData> {
    const asked = normalizeAnalyticsRange(params?.rangeKey, params?.from, params?.to)
    const tab = params?.tab || 'overview'
    const { from, to } = asked
    // Only the traffic tabs can show all time.
    const rangeKey = asked.rangeKey === 'all' && !isTrafficTab(tab) ? '30d' : asked.rangeKey
    const compute = () => this.computeWorkspaceData({ rangeKey, from, to, tab })
    const rangeParts = rangeKey === 'custom' ? [rangeKey, from ?? '', to ?? ''] : [rangeKey]

    try {
      const cached = cacheWithMaxAge(
        async () => {
          const data = await compute()
          if (data.failed) throw new UncachedAnalyticsFailure(data)
          return data
        },
        ['admin-analytics', ...rangeParts, tab === 'growth' || tab === 'learners' || tab === 'learning' || isTrafficTab(tab) ? tab : 'base'],
        { revalidate: ANALYTICS_CACHE_SECONDS, tags: [ADMIN_CACHE_TAGS.analytics] }
      )
      return { ...reviveAnalyticsWorkspaceData(await cached()), tab }
    } catch (err) {
      if (err instanceof UncachedAnalyticsFailure) return { ...err.data, tab }
      // The data cache itself failed (not the queries): serve this request uncached.
      console.warn('[AnalyticsService] analytics cache unavailable, computing uncached:', err)
      return compute()
    }
  }

  /**
   * Fetches and aggregates complete analytics workspace data across all 5 domains.
   *
   * Whole-table reductions run in Postgres via the admin analytics RPCs
   * (supabase/migrations/20261012000001_admin_analytics_rpc.sql, see
   * ./analytics-rpc.ts). Everything about the range comes from ./range-activity, as on
   * the dashboard.
   * Never throws: a failed section is zeroed and the payload marked `failed`.
   */
  private static async computeWorkspaceData(params: {
    rangeKey: AdminDateRangeKey
    from: string | null
    to: string | null
    tab: AdminAnalyticsTab
  }): Promise<AdminAnalyticsWorkspaceData> {
    const { rangeKey, tab } = params
    const range = resolveRange(rangeKey, params.from, params.to)
    const rangeStartIso = range.start.toISOString()
    const rangeEndIso = range.end.toISOString()

    try {
      const supabase = createServiceRoleClient()
      if (isTrafficTab(tab)) {
        const loaded = await loadTraffic(supabase, tab, range)
        const empty = this.getFallbackWorkspaceData(loaded.range, tab)
        return { ...empty, failed: undefined, traffic: loaded.traffic }
      }
      const curriculum = await fetchCurriculumData()
      const lessons = curriculum?.lessons || []

      // Map module lessons in curriculum order. The curriculum is static JSON,
      // so the lesson stats RPC is told which lessons make up each module.
      const orderedSlugs = getOrderedModuleSlugs(lessons)
      const moduleDefs: AdminModuleDef[] = orderedSlugs.map((slug, idx) => {
        const meta = CURRICULUM_MODULE_META[slug]
        return {
          slug,
          title: meta?.name || slug,
          order: idx + 1,
          lessonIds: lessons.filter((l) => l.module === slug).map((l) => l.id),
        }
      })

      // ── Parallel batch queries ──────────────────────────────────────────────
      // An RPC that errors resolves to null: its section is zeroed and the
      // payload is marked `failed`, but the rest of the page still renders.
      const [
        userStats,
        levelCounts,
        milestones,
        signUps,
        xp,
        recentlyActive,
        lessonActivity,
        lessonStats,
        answers,
        capstones,
        certificates,
        badgesAwardedRes,
        flashcardStats,
        growth,
        signupSources,
        stateWeeks,
        weeklyTotals,
        lessonStops,
      ] = await Promise.all([
        // #1 Streaks, total users, public portfolios
        fetchUserStats(supabase),
        fetchLevelCounts(supabase),
        // The funnel, course completion and started learners, shared with the dashboard
        loadLearnerMilestones().catch((err) => {
          console.error('[AnalyticsService] learner milestones failed:', err)
          return null
        }),
        loadSignUpActivity(range),
        loadXpActivity(range),
        // #6 Active in the last day, week and month
        fetchRecentlyActive(supabase, new Date()),
        loadLessonActivity(range),
        // #10 Module drop-offs
        fetchLessonCompletionStats(supabase, moduleDefs),
        loadAnswerActivity(range),
        loadCapstoneActivity(range),
        loadCertificateActivity(range),
        // Badges earned in range (user_badges has no `id` column; its key is user_id + badge_id)
        supabase
          .from('user_badges')
          .select('user_id', { count: 'exact', head: true })
          .gte('earned_at', rangeStartIso)
          .lte('earned_at', rangeEndIso),
        // #17 Flashcard SRS rows and distinct learners
        fetchFlashcardStats(supabase),
        // C6 growth head counts, only for the growth tab
        tab === 'growth' ? fetchGrowthData(supabase, rangeStartIso, rangeEndIso) : Promise.resolve(undefined),
        tab === 'growth' ? loadSignupSources(supabase, rangeStartIso, rangeEndIso) : Promise.resolve(undefined),
        tab === 'learners' ? loadLearnerStates(supabase) : Promise.resolve(undefined),
        tab === 'learners' || tab === 'learning' ? orNull(loadWeeklyTotals(supabase, 'learning')) : undefined,
        tab === 'learning' ? orNull(loadLessonStops(supabase, new Map(lessons.map((l) => [l.id, l.title])))) : undefined,
      ])

      const badgesAwarded = badgesAwardedRes.error ? null : badgesAwardedRes.count
      if (badgesAwarded === null) {
        console.error('[AnalyticsService] Badge count failed:', badgesAwardedRes.error?.message)
      }
      const failed =
        !userStats ||
        !levelCounts ||
        !milestones ||
        !xp.newVsReturning ||
        !recentlyActive ||
        !lessonStats ||
        !flashcardStats ||
        badgesAwarded === null ||
        Boolean(growth?.failed) ||
        signupSources === null ||
        stateWeeks === null ||
        weeklyTotals === null ||
        lessonStops === null

      // ── Process Learner Demographics ─────────────────────────────────────────
      const totalUsersCount = userStats?.total ?? 0
      const levelDistribution = levelCounts ? buildLevelDistribution(levelCounts) : []
      const streakDistribution = userStats ? streakDistributionFromStats(userStats) : []
      const consolidatedSeries = mergeSeries(signUps.series, xp.series, lessonActivity.series, answers.series, capstones.series)

      const learners: AdminLearnerDemographics = {
        dau: recentlyActive?.dau ?? 0,
        wau: recentlyActive?.wau ?? 0,
        mau: recentlyActive?.mau ?? 0,
        newLearners: xp.newVsReturning?.newLearners ?? 0,
        returningLearners: xp.newVsReturning?.returningLearners ?? 0,
        activeLearners: xp.activeLearners,
        totalUsers: totalUsersCount,
        levelDistribution,
        streakDistribution,
        growthSeries: consolidatedSeries,
        ...(stateWeeks !== undefined ? { stateWeeks } : {}),
        ...(tab === 'learners' ? { weeklyTotals } : {}),
      }

      // ── Process Learning Deep Analytics ──────────────────────────────────────
      // Module drop-offs and completion
      const moduleDropOffs = lessonStats ? moduleDropOffsFromStats(moduleDefs, lessonStats) : []

      const courseCompletionPct = milestones ? completionPctOf(milestones) : 0
      const moduleCompletionPct = computeModuleCompletionPct(
        moduleDropOffs.map((m) => ({ completedPct: m.completionPct }))
      )

      const learning: AdminLearningDeepAnalytics = {
        totalLessonsCompleted: lessonActivity.completed,
        courseCompletionPct,
        moduleCompletionPct,
        quizStats: answers.quizStats,
        moduleDropOffs,
        learningSeries: consolidatedSeries,
        ...(tab === 'learning' ? { weeklyTotals, lessonStops } : {}),
      }

      // ── Process Engagement Analytics ─────────────────────────────────────────
      const engagement: AdminEngagementAnalytics = {
        streakDistribution,
        xpEarned: xp.xpEarned,
        xpBySource: xp.xpBySource,
        flashcardsInReview: flashcardStats?.total ?? 0,
        activeFlashcardLearners: flashcardStats?.distinctUsers ?? 0,
        dailyXpSeries: xp.dailyXp,
      }

      // ── Process Outcomes & Achievements ──────────────────────────────────────
      const publicPortfoliosCount = userStats?.publicPortfolios ?? 0

      const outcomes: AdminOutcomesAnalytics = {
        certificatesIssued: certificates.issued,
        capstonesSubmitted: capstones.submitted,
        capstonesReviewed: capstones.reviewed,
        badgesAwarded: badgesAwarded ?? 0,
        publicPortfolios: publicPortfoliosCount,
        certificateSeries: certificates.daily,
      }

      // ── Process Executive Overview & Funnel ──────────────────────────────────
      const { startedLearners, startedLearnersTrend } = milestones
        ? startedLearnersIn(milestones, range)
        : { startedLearners: 0, startedLearnersTrend: null }

      const overview: AdminExecutiveOverview = {
        kpis: {
          totalUsers: totalUsersCount,
          activeLearners: xp.activeLearners,
          newUsers: signUps.newUsers,
          startedLearners,
          lessonsCompleted: lessonActivity.completed,
          courseCompletionPct,
          xpEarned: xp.xpEarned,
          certificatesIssued: certificates.issued,
          trends: {
            totalUsers: computeTrend(totalUsersCount, totalUsersCount - signUps.newUsers),
            activeLearners: computeTrend(xp.activeLearners, xp.activeLearnersPrevious),
            newUsers: computeTrend(signUps.newUsers, signUps.newUsersPrevious),
            startedLearners: startedLearnersTrend,
            lessonsCompleted: computeTrend(lessonActivity.completed, lessonActivity.completedPrevious),
            courseCompletionPct: null,
            xpEarned: computeTrend(xp.xpEarned, xp.xpEarnedPrevious),
            certificatesIssued: computeTrend(certificates.issued, certificates.issuedPrevious),
          },
        },
        funnel: milestones ? buildLearnerFunnel(milestones) : [],
        consolidatedSeries,
      }

      return {
        range,
        tab,
        overview,
        learners,
        learning,
        engagement,
        outcomes,
        ...(growth ? { growth: { ...growth, signupSources } } : {}),
        ...(failed ? { failed: true } : {}),
      }
    } catch (err) {
      console.error('[AnalyticsService] Error aggregating analytics workspace data:', err)
      return this.getFallbackWorkspaceData(range, tab)
    }
  }

  /** Safe empty fallback structure if DB queries fail. */
  private static getFallbackWorkspaceData(
    range: AdminDateRange,
    tab: AdminAnalyticsTab
  ): AdminAnalyticsWorkspaceData {
    return {
      range,
      tab,
      failed: true,
      overview: {
        kpis: {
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
        },
        funnel: [],
        consolidatedSeries: [],
      },
      learners: {
        dau: 0,
        wau: 0,
        mau: 0,
        newLearners: 0,
        returningLearners: 0,
        activeLearners: 0,
        totalUsers: 0,
        levelDistribution: [],
        streakDistribution: [],
        growthSeries: [],
      },
      learning: {
        totalLessonsCompleted: 0,
        courseCompletionPct: 0,
        moduleCompletionPct: 0,
        quizStats: {
          questionsAnswered: 0,
          correctAnswers: 0,
          correctPct: null,
          quizzesTaken: 0,
          avgScorePct: null,
          scoreDistribution: [],
        },
        moduleDropOffs: [],
        learningSeries: [],
      },
      engagement: {
        streakDistribution: [],
        xpEarned: 0,
        xpBySource: [],
        flashcardsInReview: 0,
        activeFlashcardLearners: 0,
        dailyXpSeries: [],
      },
      outcomes: {
        certificatesIssued: 0,
        capstonesSubmitted: 0,
        capstonesReviewed: 0,
        badgesAwarded: 0,
        publicPortfolios: 0,
        certificateSeries: [],
      },
      ...(tab === 'growth' ? { growth: emptyGrowthData() } : {}),
    }
  }
}
