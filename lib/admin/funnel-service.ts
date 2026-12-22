import { createServiceRoleClient } from '../supabase'
import { fetchAllRows } from '@/lib/db/pagination'
import {
  computeActivationFunnel,
  computeReturnCohorts,
  computeReviewUsage,
  computeCapstoneReality,
  type BaselineUserRow,
  type BaselineProgressRow,
  type BaselineXpEventRow,
  type BaselineCapstoneRow,
} from './baseline-aggregation'
import { cacheWithMaxAge } from './bounded-cache'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import {
  assembleActivationFunnelStages,
  computeOnboardingStepFunnel,
  computeCompletedLessonDistribution,
  computeDeepDiveEngagement,
  computeReviewPctOfOpeners,
  type ActivationFunnelView,
  type OnboardingStepUserRow,
} from './funnel-aggregation'

/**
 * Phase 2 — server-side activation funnel service.
 *
 * The live counterpart to the Phase 0.B `scripts/baseline-report.ts` point-in-time
 * report: it reads the same authoritative, server-side rows
 * (`users`, `user_lesson_progress`, `xp_events`, `capstone_submissions`) and composes
 * them through the pure functions in `baseline-aggregation.ts` and `funnel-aggregation.ts`.
 *
 * No GA4. IMPLEMENTATION_PLAN.md correction C2: GA4/GTM are consent-gated and describe an
 * unrepresentative subset, so the business-critical funnel is derived here from data the
 * server already writes regardless of cookie consent.
 *
 * Every step is counted among the rows of `public.users`. Email confirmation lives with the
 * sign-in accounts, a different set of people, so it is not a step.
 */

/** The return cohort only holds accounts old enough to have a day 7 (see `computeReturnCohorts`). */
const RETURN_COHORT_WINDOW_DAYS = 7

/** The reads below cover whole tables, and the numbers move slowly. */
const FUNNEL_CACHE_SECONDS = 300

interface FunnelRows {
  users: Array<BaselineUserRow & OnboardingStepUserRow>
  progress: Array<BaselineProgressRow & { deep_dive_opened_at: string | null }>
  xpEvents: BaselineXpEventRow[]
  capstones: BaselineCapstoneRow[]
}

async function fetchFunnelRows(): Promise<FunnelRows> {
  const supabase = createServiceRoleClient()
  const [users, progress, xpEvents, capstones] = await Promise.all([
    fetchAllRows<FunnelRows['users'][number]>((from, to) =>
      supabase
        .from('users')
        .select('id, created_at, onboarding_completed, onboarding_step_reached, terms_accepted_at')
        .order('id')
        .range(from, to)
    ),
    fetchAllRows<FunnelRows['progress'][number]>((from, to) =>
      supabase
        .from('user_lesson_progress')
        .select('user_id, lesson_id, status, theory_read_at, completed_at, quiz_attempts, deep_dive_opened_at')
        .order('user_id')
        .order('lesson_id')
        .range(from, to)
    ),
    fetchAllRows<BaselineXpEventRow>((from, to) =>
      supabase.from('xp_events').select('user_id, source_type, created_at').order('id').range(from, to)
    ),
    fetchAllRows<BaselineCapstoneRow>((from, to) =>
      supabase.from('capstone_submissions').select('user_id, module_slug, status').order('id').range(from, to)
    ),
  ])
  return { users, progress, xpEvents, capstones }
}

function buildView({ users, progress, xpEvents, capstones }: FunnelRows, now: Date): ActivationFunnelView {
  const funnel = computeActivationFunnel(users, progress)
  const knownUserIds = new Set(users.map((u) => u.id))
  const openers = new Set(progress.map((row) => row.user_id))
  // Reviews are read as a share of the people who opened a lesson, so only theirs count.
  const review = computeReviewUsage(
    xpEvents.filter((event) => event.user_id && openers.has(event.user_id) && knownUserIds.has(event.user_id)),
    now
  )

  return {
    generatedAt: now.toISOString(),
    registered: funnel.registered,
    stages: assembleActivationFunnelStages(funnel),
    neverOpenedLesson: funnel.neverOpenedLesson,
    openedButNeverCompleted: funnel.openedButNeverCompleted,
    onboardingSteps: computeOnboardingStepFunnel(users),
    returns: computeReturnCohorts(users, xpEvents, now),
    returnCohortWindowDays: RETURN_COHORT_WINDOW_DAYS,
    review,
    reviewPctOfOpeners: computeReviewPctOfOpeners(funnel, review),
    capstone: computeCapstoneReality(capstones),
    continued: computeCompletedLessonDistribution(progress, knownUserIds),
    deepDive: computeDeepDiveEngagement(progress, knownUserIds),
  }
}

const loadActivationFunnel = cacheWithMaxAge(
  async () => buildView(await fetchFunnelRows(), new Date()),
  ['admin-activation-funnel'],
  { revalidate: FUNNEL_CACHE_SECONDS, tags: [ADMIN_CACHE_TAGS.funnel] }
)

export class FunnelService {
  /**
   * The authoritative signup → capstone activation funnel, cached for five minutes. A failed
   * read is not cached: it returns an empty view with `failed: true`.
   */
  static async getActivationFunnel(): Promise<ActivationFunnelView> {
    try {
      return await loadActivationFunnel()
    } catch (err) {
      console.error('[FunnelService] Failed to aggregate activation funnel:', err)
      const empty = buildView({ users: [], progress: [], xpEvents: [], capstones: [] }, new Date())
      return { ...empty, stages: [], failed: true }
    }
  }
}
