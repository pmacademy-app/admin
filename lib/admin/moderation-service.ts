/**
 * Moderation data service (Phase 5).
 *
 * Raw row fetching + mutations for the Moderation workspace: capstone
 * submissions (with learner attribution + module titles), the capstone
 * review mutation (approve/reject), and the public portfolio directory.
 *
 * Testimonials + product feedback reuse `FeedbackAdminService` from
 * `feedback-service.ts`. DB failures degrade to empty results with a
 * `failed` flag so workspaces can render an error state (spec §63).
 */

import { createServiceRoleClient } from '../supabase'
import { logAdminAction } from './guard'
import { logAdminRouteFailure } from './route-failure'
import { trackProductEvent } from '@/lib/events/product-events'
import { getCapstoneDefinition } from '@/config/capstones'
import { MAX_OFFSET, MAX_PAGE_SIZE } from '@/lib/api/pagination'
import { revalidateLearner } from '@/lib/learner-revalidate'
import { capstoneOgCardPaths, portfolioOgCardPaths } from '@/lib/og/revalidate-capstone-cards'
import { capstoneSharePath } from '@/lib/portfolio'
import { publicPortfolioPaths } from '@/lib/portfolio-revalidate'
import { runCountedPage, type RangeableCountQuery } from './counted-page'
import { wherePublicCapstone } from './public-capstones'
import { buildIlikeOrFilter, escapeIlikeTerm } from './search-filter'
import type { AdminCapstoneListRow, AdminCapstoneRow, AdminPortfolioRow } from './achievements-aggregation'

// ---------------------------------------------------------------------------
// Server-side paging for the Moderation tabs (admin R6 B7).
//
// Every moderation list used to load the whole table and filter in the client. The
// paged variants below push the client's status/search filters into the query and
// return one page plus the exact total. The filter semantics deliberately mirror the
// client views (CapstonesView, PortfoliosView, FellowRequestsView,
// FeedbackModerationView, FeedbackListView) so moving a filter server-side never
// changes what it returns.
// ---------------------------------------------------------------------------

/** Rows per moderation page (decision 5). */
export const MODERATION_PAGE_SIZE = 25

export interface ModerationPageParams {
  /** Status filter; an unknown value falls back to the list's default (as the views do). */
  status?: string | null
  /** 1-based page number. */
  page?: number | string | null
  pageSize?: number | string | null
}

export interface ModerationPage<T> {
  items: T[]
  /** Exact number of rows matching the filters (not just this page). */
  total: number
  page: number
  pageSize: number
  /** True when the database read failed; `items` is then empty. */
  failed: boolean
}

/**
 * Clamps caller-supplied paging to the server's bounds and converts it to the inclusive
 * PostgREST range. A malformed value falls back to the default rather than erroring.
 */
export function normalizeModerationPaging(
  page?: number | string | null,
  pageSize?: number | string | null
): { page: number; pageSize: number; from: number; to: number } {
  const asInt = (value: number | string | null | undefined): number | null => {
    if (value === null || value === undefined || value === '') return null
    const parsed = Math.floor(Number(value))
    return Number.isFinite(parsed) ? parsed : null
  }
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, asInt(pageSize) ?? MODERATION_PAGE_SIZE))
  const maxPage = Math.floor(MAX_OFFSET / size) + 1
  const p = Math.min(maxPage, Math.max(1, asInt(page) ?? 1))
  const from = (p - 1) * size
  return { page: p, pageSize: size, from, to: from + size - 1 }
}

/** The URL params that drive the Moderation workspace (decision 5). */
export const MODERATION_URL_PARAMS = ['tab', 'status', 'q', 'page', 'capstone'] as const
export type ModerationUrlParams = Partial<Record<(typeof MODERATION_URL_PARAMS)[number], string>>

/**
 * Reduces raw page `searchParams` to the moderation params as plain strings. A repeated
 * param (`?q=a&q=b`) arrives as an array and is dropped, so the client views never
 * receive a non-string.
 */
export function normalizeModerationSearchParams(
  raw: Record<string, string | string[] | undefined>
): ModerationUrlParams {
  const params: ModerationUrlParams = {}
  for (const key of MODERATION_URL_PARAMS) {
    const value = raw[key]
    if (typeof value === 'string') params[key] = value
  }
  return params
}

/**
 * Where to send the admin when the requested page is past the end of a list that still
 * has rows (the last row of the last page was just reviewed, or a hand-typed `?page=99`):
 * the last page that has rows, with `tab`, `status`, `q` and `capstone` kept. Returns null
 * when the page should render as it is, including an empty page 1 and a failed load.
 */
export function moderationLastPagePath(
  tab: string,
  params: ModerationUrlParams,
  list: { items: readonly unknown[]; total: number; page: number; pageSize: number; failed?: boolean }
): string | null {
  if (list.failed || list.items.length > 0 || list.total <= 0 || list.page <= 1) return null
  const lastPage = Math.ceil(list.total / list.pageSize)
  // The total says this page has rows (the list changed between two reads): do not loop.
  if (lastPage >= list.page) return null
  const next = new URLSearchParams({ tab })
  if (params.status) next.set('status', params.status)
  if (params.q) next.set('q', params.q)
  if (lastPage > 1) next.set('page', String(lastPage))
  if (params.capstone) next.set('capstone', params.capstone)
  return `/admin/moderation?${next.toString()}`
}

/** Returns `status` when it is one of `allowed`, else `fallback`. */
export function normalizeModerationStatus<S extends string>(
  status: string | null | undefined,
  allowed: readonly S[],
  fallback: S
): S {
  return status && (allowed as readonly string[]).includes(status) ? (status as S) : fallback
}

// The search-term escaping lives in ./search-filter and the counted page read in
// ./counted-page, so the other admin services can use them without importing this module;
// re-exported here for existing importers.
export { buildIlikeOrFilter, escapeIlikeTerm }
export { runCountedPage, type RangeableCountQuery }

/** Status values the Capstones tab offers (CapstonesView STATUS_FILTERS). */
export const CAPSTONE_STATUS_FILTERS = ['all', 'submitted', 'reviewed', 'draft'] as const
export type CapstoneStatusFilter = (typeof CAPSTONE_STATUS_FILTERS)[number]

/** Tabs the Portfolios view offers: pending = not yet Fellow, verified = Fellow. */
export const PORTFOLIO_STATUS_FILTERS = ['pending', 'verified', 'all'] as const
export type PortfolioStatusFilter = (typeof PORTFOLIO_STATUS_FILTERS)[number]

/** Set when the learner could not be looked up: name, username and public link are then unknown. */
interface LearnerLookup {
  learnerLookupFailed?: boolean
}
export type ModerationCapstoneListRow = AdminCapstoneListRow & LearnerLookup
export type ModerationCapstoneRow = AdminCapstoneRow & LearnerLookup

export type ModerationPortfolioRow = AdminPortfolioRow & {
  /** The capstones could not be counted, so `capstoneCount` is 0 only as a stand-in. */
  capstoneCountFailed?: boolean
}

export interface AdminPortfolioCounts {
  /** All public portfolios, ignoring the tab and the search (the view's KPI row). */
  all: number
  pending: number
  verified: number
}

const CAPSTONE_COLUMNS = 'id, user_id, module_slug, brief_version, content, status, is_public, submitted_at, reviewed_at'
const PORTFOLIO_USER_COLUMNS = 'id, name, username, email, avatar_url, bio, is_fellow, is_portfolio_public, created_at'
/** Columns the Portfolios search matches (PortfoliosView: learner name, handle, email, bio). */
const PORTFOLIO_SEARCH_COLUMNS = ['name', 'username', 'email', 'bio'] as const
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface CapstoneSubmissionRow {
  id: string
  user_id: string | null
  module_slug: string
  brief_version: number
  content: string
  status: string
  is_public: boolean
  submitted_at: string
  reviewed_at: string | null
}

interface DBChain {
  [method: string]: (...args: unknown[]) => DBChain & Promise<{ data: unknown; error: unknown }>
}

interface UserRow {
  id: string
  name?: string | null
  username?: string | null
  email?: string | null
  avatar_url?: string | null
  bio?: string | null
  is_fellow?: boolean
  is_portfolio_public?: boolean | null
  created_at?: string
}

/**
 * The public-page fields of an admin capstone row (admin R6 C4). The page at
 * `capstoneSharePath` is available for a submitted or reviewed capstone that is public on
 * a public portfolio (owner decision: it does not wait for review). The admin link here is
 * deliberately narrower (R6 decision): `publicPath` is only set for a reviewed, public
 * capstone whose owner has a username and a public portfolio.
 */
export function capstonePublicLink(
  s: { module_slug: string; status: string; is_public: boolean },
  user: { username?: string | null; is_portfolio_public?: boolean | null } | undefined
): Pick<AdminCapstoneRow, 'username' | 'portfolioPublic' | 'publicPath'> {
  const username = typeof user?.username === 'string' && user.username ? user.username : null
  const portfolioPublic = user?.is_portfolio_public === true
  const linkable = s.status === 'reviewed' && s.is_public === true && username !== null && portfolioPublic
  return {
    username,
    portfolioPublic,
    publicPath: linkable ? capstoneSharePath(username, s.module_slug) : null,
  }
}

interface CapstoneForReview {
  id: string
  user_id: string | null
  module_slug: string
  brief_version: number
  status: string
  is_public: boolean | null
  submitted_at: string
  reviewed_at: string | null
}

/** What earlier reviews left on the row. Null when the database has nowhere to keep it. */
interface ReviewHistoryEntry {
  action?: string
  /** Whether the capstone was public before this review, or before the reviews that took it down. */
  was_public?: boolean
}

interface StoredFeedback {
  revision_count: number | null
  review_history: unknown[] | null
  review_scores: Record<string, number> | null
  review_feedback: string | null
}

const REVIEW_COLUMNS = 'id, user_id, module_slug, brief_version, status, is_public, submitted_at, reviewed_at'
/**
 * Added by the web repo's migration 20261113000004, which a database may not have yet. A review
 * works without them: the decision is saved, the scores and the feedback are not.
 */
const FEEDBACK_COLUMNS = ['revision_count', 'review_history', 'review_scores', 'review_feedback'] as const
/** How long a database without the feedback columns is not asked for them again. */
const FEEDBACK_COLUMNS_RECHECK_MS = 5 * 60_000

let feedbackColumnsMissingUntil = 0

type QueryError = { code?: string; message?: string } | null

/** The people found for a list. `failed` means one that is missing may still exist. */
interface FoundUsers {
  users: Map<string, UserRow>
  failed: boolean
}

/**
 * True when a query failed because the feedback columns do not exist, which is then remembered
 * for a few minutes. 42703 comes from Postgres, PGRST204 from an API that has not loaded the new
 * columns yet.
 */
function noticeMissingFeedbackColumns(error: QueryError): boolean {
  const missing =
    (error?.code === '42703' || error?.code === 'PGRST204') &&
    FEEDBACK_COLUMNS.some((column) => error.message?.includes(column))
  if (missing) {
    feedbackColumnsMissingUntil = Date.now() + FEEDBACK_COLUMNS_RECHECK_MS
    console.warn('[ModerationService] No columns for review scores and feedback, so they are not stored:', error.message)
  }
  return missing
}

/** Where a submission stands, for an admin whose review came too late. */
export interface CapstoneReviewState {
  status: string
  isPublic: boolean
  submittedAt: string
  reviewedAt: string | null
}

export type CapstoneReviewOutcome =
  /** `feedbackStored` is false when the decision was saved but the scores and feedback were not. */
  | { status: 'ok'; isPublic: boolean; feedbackStored: boolean; learnerCachePurged: boolean }
  | { status: 'not_found' }
  /** Someone else reviewed it, or the learner sent a new version. Nothing was changed. */
  | { status: 'conflict'; current: CapstoneReviewState }
  | { status: 'failed' }

/** The capstone as the admin saw it when they decided. What is left out is not checked. */
export interface ExpectedCapstone {
  expectedSubmittedAt?: string
  expectedStatus?: string
  expectedIsPublic?: boolean
}

const toReviewState = (row: CapstoneForReview): CapstoneReviewState => ({
  status: row.status,
  isPublic: row.is_public === true,
  submittedAt: row.submitted_at,
  reviewedAt: row.reviewed_at,
})

const isAsExpected = (now: CapstoneReviewState, expected: ExpectedCapstone): boolean =>
  (expected.expectedSubmittedAt === undefined || Date.parse(expected.expectedSubmittedAt) === Date.parse(now.submittedAt)) &&
  (expected.expectedStatus === undefined || expected.expectedStatus === now.status) &&
  (expected.expectedIsPublic === undefined || expected.expectedIsPublic === now.isPublic)

export class ModerationService {
  /**
   * Resolves learner display names for a set of user ids (targeted, bounded query). A failed read
   * does not throw: the submissions are still worth showing without the names.
   */
  private static async fetchUsersByIds(
    supabase: ReturnType<typeof createServiceRoleClient>,
    userIds: string[]
  ): Promise<FoundUsers> {
    const uniqueIds = [...new Set(userIds)]
    const users = new Map<string, UserRow>()
    let failed = false
    // Chunked `.in()` to stay well under PostgREST's URL-length limit.
    const CHUNK = 500
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const chunk = uniqueIds.slice(i, i + CHUNK)
      const { data, error } = await supabase
        .from('users')
        .select('id, name, username, email, is_portfolio_public')
        .in('id', chunk)
      if (error) {
        console.warn('[ModerationService] Learners could not be read:', error)
        failed = true
      }
      for (const row of (data || []) as unknown as UserRow[]) {
        users.set(row.id, row)
      }
    }
    return { users, failed }
  }

  /** Resolves a learner display name from a user row (or a fallback). */
  private static resolveLearnerName(user: UserRow | undefined, fallback: string): string {
    return user?.name || user?.username || user?.email?.split('@')[0] || fallback
  }

  /**
   * Maps a submission row onto the list shape (learner name + module titles). The essay is
   * read here only to count its words; it is not part of the result.
   */
  private static toCapstoneListRow(s: CapstoneSubmissionRow, found: FoundUsers): ModerationCapstoneListRow {
    const user = s.user_id ? found.users.get(s.user_id) : undefined
    const definition = getCapstoneDefinition(s.module_slug, s.brief_version)
    return {
      id: s.id,
      userId: s.user_id,
      learnerName: this.resolveLearnerName(user, 'Learner'),
      learnerLookupFailed: found.failed && Boolean(s.user_id) && !user,
      moduleSlug: s.module_slug,
      briefVersion: s.brief_version,
      moduleTitle: definition?.moduleTitle || s.module_slug,
      capstoneTitle: definition?.title || s.module_slug,
      status: s.status,
      isPublic: s.is_public,
      submittedAt: s.submitted_at,
      reviewedAt: s.reviewed_at ?? null,
      wordCount: s.content.trim().split(/\s+/).filter(Boolean).length,
      ...capstonePublicLink(s, user),
    }
  }

  /** The full admin capstone shape, essay included, for the review drawer. */
  private static toCapstoneRow(s: CapstoneSubmissionRow, found: FoundUsers): ModerationCapstoneRow {
    return { ...this.toCapstoneListRow(s, found), content: s.content }
  }

  /**
   * One page of the capstone queue (admin R6 B7).
   *
   * Filter: `status` is one of CAPSTONE_STATUS_FILTERS ('all' when absent or unknown, as
   * CapstonesView does) and is an exact `status` match.
   *
   * Order: the view sorts awaiting-review submissions (status 'submitted', no reviewed_at;
   * a resubmission clears reviewed_at, so it counts as awaiting) first, oldest first, then everything else newest first. PostgREST cannot order by
   * that expression, so the list is read as two segments — awaiting, then the rest — and
   * the page window is split across them. Both segments are counted up front, so no slice
   * is ever requested past its end. Learner names come from one batched `users` lookup.
   *
   * List rows carry `wordCount` but no `content`: the table never renders the essay,
   * and the review drawer reads it through `getCapstoneById`.
   */
  public static async getCapstonesPage(
    params: ModerationPageParams = {}
  ): Promise<ModerationPage<ModerationCapstoneListRow>> {
    const { page, pageSize, from, to } = normalizeModerationPaging(params.page, params.pageSize)
    const status = normalizeModerationStatus(params.status, CAPSTONE_STATUS_FILTERS, 'all')
    const supabase = createServiceRoleClient()
    const table = () => supabase.from('capstone_submissions')

    // Awaiting review only exists in 'all' and 'submitted'.
    const hasAwaiting = status === 'all' || status === 'submitted'
    const awaiting = (columns: string, head: boolean) =>
      table()
        .select(columns, { count: 'exact', head })
        .eq('status', 'submitted')
        .is('reviewed_at', null)
    const rest = (columns: string, head: boolean) => {
      const q = table().select(columns, { count: 'exact', head })
      if (status === 'all') return q.or('status.neq.submitted,reviewed_at.not.is.null')
      if (status === 'submitted') return q.eq('status', 'submitted').not('reviewed_at', 'is', null)
      return q.eq('status', status)
    }

    try {
      const [awaitingCount, restCount] = await Promise.all([
        hasAwaiting ? awaiting('id', true) : Promise.resolve({ count: 0, error: null }),
        rest('id', true),
      ])
      if (awaitingCount.error) throw awaitingCount.error
      if (restCount.error) throw restCount.error
      const awaitingTotal = awaitingCount.count ?? 0
      const restTotal = restCount.count ?? 0

      // Split the [from, to] window across the two segments.
      const awaitingTo = Math.min(to, awaitingTotal - 1)
      const restFrom = Math.max(0, from - awaitingTotal)
      const restTo = Math.min(to - awaitingTotal, restTotal - 1)

      const [awaitingRows, restRows] = await Promise.all([
        from <= awaitingTo
          ? awaiting(CAPSTONE_COLUMNS, false)
              .order('submitted_at', { ascending: true })
              .order('id', { ascending: true })
              .range(from, awaitingTo)
          : Promise.resolve({ data: [], error: null }),
        restFrom <= restTo
          ? rest(CAPSTONE_COLUMNS, false)
              .order('submitted_at', { ascending: false })
              .order('id', { ascending: false })
              .range(restFrom, restTo)
          : Promise.resolve({ data: [], error: null }),
      ])
      if (awaitingRows.error) throw awaitingRows.error
      if (restRows.error) throw restRows.error

      const rows = [
        ...((awaitingRows.data || []) as unknown as CapstoneSubmissionRow[]),
        ...((restRows.data || []) as unknown as CapstoneSubmissionRow[]),
      ]
      const found = await this.fetchUsersByIds(
        supabase,
        rows.map((s) => s.user_id).filter((id): id is string => Boolean(id))
      )

      return {
        items: rows.map((s) => this.toCapstoneListRow(s, found)),
        total: awaitingTotal + restTotal,
        page,
        pageSize,
        failed: false,
      }
    } catch (err) {
      console.warn('[ModerationService] getCapstonesPage failed:', err)
      return { items: [], total: 0, page, pageSize, failed: true }
    }
  }

  /**
   * One capstone submission by id, for the review drawer (admin R6 B7: the drawer no
   * longer depends on the row being on the current page). A malformed id or a missing
   * row returns `capstone: null` without failing.
   */
  public static async getCapstoneById(
    id: string
  ): Promise<{ capstone: ModerationCapstoneRow | null; failed: boolean }> {
    if (typeof id !== 'string' || !UUID_RE.test(id)) return { capstone: null, failed: false }
    const supabase = createServiceRoleClient()
    try {
      const { data, error } = await supabase
        .from('capstone_submissions')
        .select(CAPSTONE_COLUMNS)
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      if (!data) return { capstone: null, failed: false }
      const row = data as unknown as CapstoneSubmissionRow
      const found = await this.fetchUsersByIds(supabase, row.user_id ? [row.user_id] : [])
      return { capstone: this.toCapstoneRow(row, found), failed: false }
    } catch (err) {
      console.warn('[ModerationService] getCapstoneById failed:', err)
      return { capstone: null, failed: true }
    }
  }

  /**
   * Reviews a capstone submission (spec §5.7, gap G3; review lifecycle closed in Phase 8.2).
   *
   * The schema has no `rejected` status. Every review sets `status: 'reviewed'`, and the decision
   * itself is the last entry of `review_history`. Whether a capstone is public is the learner's
   * choice: approving never publishes one they kept private. Rejecting or asking for changes takes
   * it down (`is_public: false`). Every action is audit-logged.
   *
   * Phase 8.2 closes the loop: the first review stamps `reviewed_at`/`reviewed_by` (preserved on
   * any later approve/reject change so turnaround measures the *first* decision) and dispatches a
   * `capstone.reviewed` in-app notification to the submitting learner. Both effects are idempotent:
   *   - `reviewed_at`/`reviewed_by` are only written when currently null, so repeating the action
   *     never moves the timestamp.
   *   - the notification is dispatched on the first transition into reviewed (the row was not
   *     previously reviewed) and when a later review brings back a capstone that an earlier one
   *     took down (reject, then approve). Each dispatch carries a stable event id, so a repeated
   *     review never produces a duplicate: the published email is keyed per submission, and the
   *     in-app write is keyed by the event id. The publishing re-review has its own id
   *     (`capstone-reviewed-<id>-published`), so it adds one in-app row saying "published".
   *   - a learner resubmission clears `reviewed_at`/`reviewed_by` (capstones-db, the old review is
   *     kept in review_history), so the new revision is awaiting again and its first review is a
   *     "first review" here: it is stamped and notified, keyed `capstone-reviewed-<id>-r<revision>`.
   *
   * Reviews are safe against each other: see the conditional update below. The loser of a race
   * gets the current state back and none of its side effects run.
   *
   * This method performs the server-side authorization boundary's *work*; authorization itself is
   * enforced upstream (the `/api/admin/capstones/[id]/review` route is admin-gated via `withRoute`),
   * so a learner can never reach this path for their own submission.
   */
  public static async reviewCapstone(
    adminUserId: string,
    adminEmail: string,
    submissionId: string,
    review: {
      action: 'approve' | 'reject' | 'request_changes'
      scores?: Record<string, number>
      feedback?: string
      emailLearner?: boolean
    } & ExpectedCapstone
  ): Promise<CapstoneReviewOutcome> {
    const supabase = createServiceRoleClient()
    const { action } = review
    try {
      const read = await this.readCapstoneForReview(supabase, submissionId)
      if (!read) return { status: 'not_found' }
      const { current, stored } = read
      const now = toReviewState(current)
      if (!isAsExpected(now, review)) return { status: 'conflict', current: now }

      // A review always leaves status 'reviewed', so a 'submitted' row is a revision nobody has
      // reviewed yet, even when it still carries reviewed_at (a resubmission saved before the
      // resubmit path started clearing it).
      const alreadyReviewed = Boolean(current.reviewed_at) && current.status !== 'submitted'
      // The learner decides whether it is public. An approval only brings back what an earlier
      // review of this same version took down.
      const history = (Array.isArray(stored?.review_history) ? stored.review_history : []) as ReviewHistoryEntry[]
      const tookDown = alreadyReviewed && history.at(-1)?.was_public === true
      const wasPublished = history.some((entry) => entry.action === 'approve' && entry.was_public === true)
      const isPublic = action === 'approve' && (current.is_public === true || tookDown)
      // Approving a capstone that is approved and public already is not a change.
      const publishedNow = isPublic && !(current.status === 'reviewed' && current.is_public === true)
      const reviewedAtIso = new Date().toISOString()

      // Always set status + visibility. Stamp reviewed_at/reviewed_by only on the first review so
      // the turnaround clock is not reset by a later approve or reject change.
      const decision: Record<string, unknown> = { status: 'reviewed', is_public: isPublic }
      if (!alreadyReviewed) {
        decision.reviewed_at = reviewedAtIso
        decision.reviewed_by = adminUserId
      }
      const feedback = stored && {
        review_scores: review.scores ?? stored.review_scores ?? null,
        review_feedback: review.feedback ?? stored.review_feedback ?? null,
        review_history: [
          ...history,
          {
            action,
            was_public: current.is_public === true || tookDown,
            scores: review.scores ?? null,
            feedback: review.feedback ?? null,
            reviewed_at: reviewedAtIso,
            reviewed_by: adminUserId,
          },
        ],
      }

      const { saved, feedbackStored } = await this.saveReview(supabase, current, decision, feedback)
      if (!saved) {
        const latest = await this.readCapstoneForReview(supabase, submissionId)
        return latest ? { status: 'conflict', current: toReviewState(latest.current) } : { status: 'not_found' }
      }

      if (current.user_id) {
        await trackProductEvent('capstone_reviewed', current.user_id, {
          submission_id: submissionId,
          action,
          module_slug: current.module_slug,
        })
      }

      await logAdminAction(adminUserId, adminEmail, `capstone_${action}`, 'capstone_submission', submissionId, {
        action,
        isPublic,
        emailLearner: review.emailLearner !== false,
      })

      const revisionCount = stored?.revision_count ?? 0
      // Notify the learner on the first review, or when a re-review brings the capstone back.
      if ((!alreadyReviewed || publishedNow) && current.user_id) {
        await this.dispatchCapstoneReviewedNotification(supabase, {
          submissionId,
          userId: current.user_id,
          moduleSlug: current.module_slug,
          briefVersion: current.brief_version,
          isPublished: isPublic,
          sendEmail: review.emailLearner !== false,
          reviewedAt: reviewedAtIso,
          action,
          feedback: review.feedback,
          revisionCount,
          // The first review of the first revision keeps the plain event id. A later review that
          // publishes gets its own, or its in-app notice would be dropped as a duplicate of the
          // first review's. Work that was approved before and improved since is told by its revision.
          publishedOnReReview:
            publishedNow && (alreadyReviewed || revisionCount > 0) && !(wasPublished && !alreadyReviewed),
        })
      }

      return {
        status: 'ok',
        isPublic,
        feedbackStored,
        learnerCachePurged: await this.purgeCapstonePages(supabase, current.user_id, current.module_slug),
      }
    } catch (err) {
      console.error('[ModerationService] reviewCapstone failed:', err)
      await logAdminRouteFailure({
        operation: 'admin.capstones.review',
        summary: 'A capstone review could not be saved',
        error: err,
        userId: adminUserId,
      })
      return { status: 'failed' }
    }
  }

  /** `stored` is null when the database has no columns for scores, feedback and history. */
  private static async readCapstoneForReview(
    supabase: ReturnType<typeof createServiceRoleClient>,
    submissionId: string
  ): Promise<{ current: CapstoneForReview; stored: StoredFeedback | null } | null> {
    const read = async (columns: string) =>
      (await (supabase.from('capstone_submissions') as unknown as DBChain)
        .select(columns)
        .eq('id', submissionId)
        .maybeSingle()) as unknown as { data: (CapstoneForReview & StoredFeedback) | null; error: QueryError }

    let hasFeedback = Date.now() >= feedbackColumnsMissingUntil
    let { data, error } = await read(hasFeedback ? `${REVIEW_COLUMNS}, ${FEEDBACK_COLUMNS.join(', ')}` : REVIEW_COLUMNS)
    if (hasFeedback && noticeMissingFeedbackColumns(error)) {
      hasFeedback = false
      ;({ data, error } = await read(REVIEW_COLUMNS))
    }
    if (error) throw new Error(error.message || 'capstone read failed')
    return data && { current: data, stored: hasFeedback ? data : null }
  }

  /**
   * Saves a review over the version that was read. A second review of the same version, or a
   * resubmission in between, changes one of the compared columns, and then nothing is saved.
   */
  private static async saveReview(
    supabase: ReturnType<typeof createServiceRoleClient>,
    current: CapstoneForReview,
    decision: Record<string, unknown>,
    feedback: Record<string, unknown> | null
  ): Promise<{ saved: boolean; feedbackStored: boolean }> {
    const update = (supabase.from('capstone_submissions') as unknown as DBChain)
      .update({ ...decision, ...feedback })
      .eq('id', current.id)
      .eq('status', current.status)
      .eq('submitted_at', current.submitted_at)
      .is('is_public', current.is_public)
    const { data, error } = (await (current.reviewed_at
      ? update.eq('reviewed_at', current.reviewed_at)
      : update.is('reviewed_at', null)
    ).select('id')) as { data: unknown; error: QueryError }
    if (feedback && noticeMissingFeedbackColumns(error)) return this.saveReview(supabase, current, decision, null)
    if (error) throw new Error(error.message || 'capstone update failed')
    return { saved: Array.isArray(data) && data.length > 0, feedbackStored: feedback !== null }
  }

  /**
   * Drops the cached learner pages a review changes: the capstone lists, and the owner's public
   * portfolio, capstone page and share cards (perf plan item 13). True when the learner site
   * confirmed it; otherwise those pages catch up when their own cache expires.
   */
  private static async purgeCapstonePages(
    supabase: ReturnType<typeof createServiceRoleClient>,
    userId: string | null,
    moduleSlug: string
  ): Promise<boolean> {
    const paths = ['/capstones', '/progress']
    if (userId) {
      const { data: owner, error } = (await (supabase.from('users') as unknown as DBChain)
        .select('username')
        .eq('id', userId)
        .maybeSingle()) as unknown as { data: { username: string | null } | null; error: unknown }
      if (error) return false
      if (owner?.username) {
        paths.push(
          ...capstoneOgCardPaths(owner.username, [moduleSlug]),
          ...portfolioOgCardPaths(owner.username),
          ...publicPortfolioPaths(owner.username, [moduleSlug])
        )
      }
    }
    return (await revalidateLearner({ paths })) === 'sent'
  }

  /**
   * Tells the learner about the review: a note in the app, and one email unless `sendEmail` is
   * false (lib/notifications/events/connectors.ts picks which).
   *
   * The event id is derived from the submission id, so the in-app write path deduplicates a
   * repeated review by its idempotency key even if the domain-level first-review guard is ever
   * bypassed. Failures are swallowed: a notification problem must never fail the review itself.
   *
   * The learner's email/name/portfolio handle come from one extra `users` lookup so the envelope
   * names the real recipient and a published review can deep-link to the public portfolio. That
   * lookup is best-effort: if it fails, the notification still goes out with placeholders.
   */
  private static async dispatchCapstoneReviewedNotification(
    supabase: ReturnType<typeof createServiceRoleClient>,
    input: {
      submissionId: string
      userId: string
      moduleSlug: string
      briefVersion: number
      isPublished: boolean
      sendEmail: boolean
      reviewedAt: string
      action?: 'approve' | 'reject' | 'request_changes'
      feedback?: string
      revisionCount?: number
      /** A re-review that publishes a capstone the first review left unpublished. */
      publishedOnReReview?: boolean
    }
  ): Promise<void> {
    try {
      const { globalNotificationDispatcher } = await import('@/lib/notifications/dispatcher')
      const { initializeNotificationConnectors } = await import('@/lib/notifications/events/connectors')
      initializeNotificationConnectors()

      type LearnerRow = { email?: string | null; name?: string | null; username?: string | null; is_portfolio_public?: boolean | null }
      let learner: LearnerRow | null = null
      try {
        const { data } = (await (supabase.from('users') as unknown as DBChain)
          .select('email, name, username, is_portfolio_public')
          .eq('id', input.userId)
          .maybeSingle()) as unknown as { data: LearnerRow | null }
        learner = data ?? null
      } catch (lookupErr) {
        console.error('[ModerationService] capstone.reviewed recipient lookup failed:', lookupErr)
      }

      const username = typeof learner?.username === 'string' && learner.username ? learner.username : null
      const definition = getCapstoneDefinition(input.moduleSlug, input.briefVersion)
      // The in-app row is keyed by this id. The first review's id is `capstone-reviewed-<id>`; the
      // publishing re-review adds `-published` so the learner's bell gets the "published" notice
      // beside the earlier "listing is off" one. Both keep the `capstone-reviewed-` prefix (the
      // celebrated_at backfill and the Growth tab match on it). The celebration claim reads the
      // two rows as one capstone (verifyCapstones in achievement-celebrations.ts): it celebrates
      // at most once, through the `-published` row when there is one, and not at all if either
      // row is already celebrated. The email is keyed by submission id, not by this.
      // A resubmission (revision_count > 0) that is not published gets `-r<revision>`, so each
      // reviewed revision reaches the learner instead of being dropped as a duplicate of the first.
      const firstReviewEventId = `capstone-reviewed-${input.submissionId}`
      const revision = input.revisionCount ?? 0
      const eventId = input.publishedOnReReview
        ? `${firstReviewEventId}-published`
        : revision > 0
          ? `${firstReviewEventId}-r${revision}`
          : firstReviewEventId
      await globalNotificationDispatcher.dispatch({
        id: eventId,
        event: 'capstone.reviewed',
        userId: input.userId,
        userEmail: typeof learner?.email === 'string' ? learner.email : '',
        userName: (typeof learner?.name === 'string' && learner.name) || username || 'Learner',
        userTimezone: 'UTC',
        priority: 'medium',
        category: 'portfolio',
        occurredAt: input.reviewedAt,
        payload: {
          submissionId: input.submissionId,
          moduleSlug: input.moduleSlug,
          briefVersion: input.briefVersion,
          moduleTitle: definition?.moduleTitle || input.moduleSlug,
          isPublished: input.isPublished,
          sendEmail: input.sendEmail,
          reviewedAt: input.reviewedAt,
          action: input.action,
          feedback: input.feedback,
          revisionCount: input.revisionCount,
          username,
          isPortfolioPublic: learner?.is_portfolio_public === true,
        },
      })
    } catch (err) {
      console.error('[ModerationService] capstone.reviewed dispatch failed:', err)
    }
  }

  /**
   * Counts each user's visible capstones (submitted/reviewed, not private), in chunked `.in()` reads.
   * Null when they could not be read.
   */
  private static async fetchPublicCapstoneCounts(
    supabase: ReturnType<typeof createServiceRoleClient>,
    userIds: string[]
  ): Promise<Map<string, number> | null> {
    const capstoneCountMap = new Map<string, number>()
    const uniqueIds = [...new Set(userIds)]
    const CHUNK = 500
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const chunk = uniqueIds.slice(i, i + CHUNK)
      const { data: capstoneData, error } = await wherePublicCapstone(
        supabase.from('capstone_submissions').select('user_id').in('user_id', chunk)
      )
      if (error) {
        console.warn('[ModerationService] Public capstones could not be counted:', error)
        return null
      }

      for (const row of (capstoneData || []) as unknown as { user_id: string }[]) {
        if (row.user_id) {
          capstoneCountMap.set(row.user_id, (capstoneCountMap.get(row.user_id) || 0) + 1)
        }
      }
    }
    return capstoneCountMap
  }

  private static toPortfolioRow(u: UserRow, capstoneCountMap: Map<string, number> | null): ModerationPortfolioRow {
    return {
      userId: u.id,
      learnerName: this.resolveLearnerName(u, 'Learner'),
      email: u.email || '',
      username: u.username || null,
      avatarUrl: u.avatar_url || null,
      bio: u.bio || null,
      isPublic: true,
      isFellow: Boolean(u.is_fellow),
      joinedAt: u.created_at || '',
      capstoneCount: capstoneCountMap?.get(u.id) || 0,
      capstoneCountFailed: capstoneCountMap === null,
    }
  }

  /**
   * One page of the public portfolio directory (admin R6 B7).
   *
   * Filters (PortfoliosView): `status` 'pending' = not a Fellow, 'verified' = Fellow,
   * 'all' = both; absent or unknown → 'pending', the view's default tab. `q` is a trimmed,
   * case-insensitive substring match on name, username, email or bio (the view matched
   * the resolved learner name, which is name → username → email local part, so these
   * four columns cover it). `%` and `_` in `q` match literally.
   *
   * `counts` carries the view's KPI row — all/pending/verified over every public
   * portfolio, ignoring tab and search — so it no longer has to be derived from the page.
   */
  public static async getPortfoliosPage(
    params: ModerationPageParams & { q?: string | null } = {}
  ): Promise<ModerationPage<ModerationPortfolioRow> & { counts: AdminPortfolioCounts }> {
    const { page, pageSize, from, to } = normalizeModerationPaging(params.page, params.pageSize)
    const status = normalizeModerationStatus(params.status, PORTFOLIO_STATUS_FILTERS, 'pending')
    const q = typeof params.q === 'string' ? params.q.trim() : ''
    const supabase = createServiceRoleClient()
    const emptyCounts: AdminPortfolioCounts = { all: 0, pending: 0, verified: 0 }

    const build = () => {
      let query = supabase
        .from('users')
        .select(PORTFOLIO_USER_COLUMNS, { count: 'exact' })
        .eq('is_portfolio_public', true)
      if (status === 'pending') query = query.eq('is_fellow', false)
      if (status === 'verified') query = query.eq('is_fellow', true)
      if (q) query = query.or(buildIlikeOrFilter(PORTFOLIO_SEARCH_COLUMNS, q))
      return query.order('created_at', { ascending: false }).order('id', { ascending: false })
    }
    const headCount = (fellowOnly: boolean) => {
      const query = supabase
        .from('users')
        .select('id', { count: 'exact', head: true })
        .eq('is_portfolio_public', true)
      return fellowOnly ? query.eq('is_fellow', true) : query
    }

    try {
      const [pageResult, allRes, verifiedRes] = await Promise.all([
        runCountedPage<UserRow>(() => build() as unknown as RangeableCountQuery, from, to),
        headCount(false),
        headCount(true),
      ])
      if (allRes.error) throw allRes.error
      if (verifiedRes.error) throw verifiedRes.error

      const capstoneCountMap = await this.fetchPublicCapstoneCounts(
        supabase,
        pageResult.rows.map((u) => u.id).filter(Boolean)
      )
      const all = allRes.count ?? 0
      const verified = verifiedRes.count ?? 0

      return {
        items: pageResult.rows.map((u) => this.toPortfolioRow(u, capstoneCountMap)),
        total: pageResult.total,
        page,
        pageSize,
        failed: false,
        counts: { all, verified, pending: Math.max(0, all - verified) },
      }
    } catch (err) {
      console.warn('[ModerationService] getPortfoliosPage failed:', err)
      return { items: [], total: 0, page, pageSize, failed: true, counts: emptyCounts }
    }
  }
}