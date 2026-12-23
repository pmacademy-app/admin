import { createServiceRoleClient } from '../supabase'
import { logAdminAction, logAdminActionStrict } from './guard'
import { logAdminRouteFailure } from './route-failure'
import { AdminConsoleService } from './service'
import { createInAppNotification } from '../notifications/in-app/service'
import { calculatePortfolioReadiness } from '../portfolio-readiness'
import { isFellowEligible, type FellowRequestRowStatus } from '../fellow'
import { PublicError } from '../errors/public-error'
import {
  normalizeModerationPaging,
  normalizeModerationStatus,
  runCountedPage,
  type ModerationPage,
  type ModerationPageParams,
  type RangeableCountQuery,
} from './moderation-service'

/** Status tabs the Fellow requests view offers (FellowRequestsView). */
export const FELLOW_REQUEST_STATUS_FILTERS = ['pending', 'approved', 'rejected', 'all'] as const

interface DBChain {
  [method: string]: (...args: unknown[]) => DBChain & Promise<{ data: unknown; error: unknown }>
}

interface FellowRequestRow {
  id: string
  user_id: string
  status: string
  requested_at: string
  reviewed_by: string | null
  reviewed_at: string | null
  rejection_reason: string | null
}

export interface AdminFellowRequestItem {
  id: string
  userId: string
  userName: string
  username: string | null
  email: string | null
  status: FellowRequestRowStatus
  requestedAt: string
  reviewedBy: string | null
  reviewedAt: string | null
  rejectionReason: string | null
  /** The next five are about the learner now. `null` means it could not be read, never "no" or 0. */
  isEligible: boolean | null
  isPortfolioPublic: boolean | null
  readinessCompletedCount: number | null
  readinessTotalCount: number
  isFellow: boolean | null
  /** The learner or their public capstones could not be read, so some of the above is `null`. */
  lookupFailed?: boolean
  /**
   * The learner's Fellow history, oldest first (admin R6 C4). Empty when the history read
   * failed — a history problem never fails the queue.
   */
  history: FellowHistoryEvent[]
}

/**
 * One entry in a learner's Fellow history (admin R6 C4):
 * - `request`: a fellow_requests row (this item's own request included; match on `requestId`).
 * - `admin_grant` / `admin_revoke`: a direct status change by an admin from the users console
 *   (admin_audit_logs `grant_fellow_status` / `revoke_fellow_status`), which creates no request row.
 * - `celebration`: the in-app "you are a Fellow" notification written for a grant
 *   (in_app_notifications, idempotency key `fellow-granted-…`); `seen` is its read state.
 */
export type FellowHistoryEvent =
  | {
      kind: 'request'
      at: string
      requestId: string
      status: FellowRequestRowStatus
      reviewedAt: string | null
      rejectionReason: string | null
    }
  | { kind: 'admin_grant' | 'admin_revoke'; at: string; adminEmail: string | null }
  | { kind: 'celebration'; at: string; seen: boolean }

/** Users per batched `.in()` history read. */
const HISTORY_CHUNK = 100
/** Upper bound on rows per history source per chunk, so one noisy user cannot blow up a page. */
const HISTORY_ROW_LIMIT = 2000
const FELLOW_AUDIT_ACTIONS = ['grant_fellow_status', 'revoke_fellow_status'] as const
const FELLOW_CELEBRATION_KEY_PREFIX = 'fellow-granted-'

/** Stable order for events at the same instant: request, then admin change, then celebration. */
const HISTORY_KIND_ORDER: Record<FellowHistoryEvent['kind'], number> = {
  request: 0,
  admin_revoke: 1,
  admin_grant: 2,
  celebration: 3,
}

/** Sorts history events oldest first; ties keep a fixed kind order. Pure, exported for tests. */
export function sortFellowHistory(events: FellowHistoryEvent[]): FellowHistoryEvent[] {
  return [...events].sort((a, b) => {
    const diff = Date.parse(a.at) - Date.parse(b.at)
    if (diff !== 0 && Number.isFinite(diff)) return diff
    return HISTORY_KIND_ORDER[a.kind] - HISTORY_KIND_ORDER[b.kind]
  })
}

interface AuditLogRow {
  target_id: string | null
  action: string
  admin_email: string | null
  created_at: string
}

interface CelebrationRow {
  user_id: string
  idempotency_key: string | null
  is_read: boolean | null
  created_at: string
}

export type FellowReviewOutcome =
  | { status: 'ok' }
  | { status: 'not_found' }
  /** Already decided, by this admin or another. Nothing was changed. */
  | { status: 'conflict'; currentStatus: string }
  /** Fellow status needs a public portfolio. */
  | { status: 'portfolio_private' }
  /** The audit log could not be written, so nothing was done and the request is still pending. */
  | { status: 'not_recorded' }
  /** Nothing was granted and the request is still pending. */
  | { status: 'failed' }

export class FellowRequestAdminService {
  /**
   * One page of the Fellow request queue (admin R6 B7).
   *
   * Filter (FellowRequestsView): `status` is 'pending', 'approved', 'rejected' or 'all';
   * absent or unknown → 'pending', the view's default tab. Exact `status` match; newest
   * request first. The view has no search, so none is offered here. The user and capstone
   * lookups are one batched `.in()` each over this page's users.
   */
  public static async getQueuePage(
    params: ModerationPageParams = {}
  ): Promise<ModerationPage<AdminFellowRequestItem>> {
    const { page, pageSize, from, to } = normalizeModerationPaging(params.page, params.pageSize)
    const status = normalizeModerationStatus(params.status, FELLOW_REQUEST_STATUS_FILTERS, 'pending')
    const supabase = createServiceRoleClient()

    const build = () => {
      let query = supabase.from('fellow_requests').select('*', { count: 'exact' })
      if (status !== 'all') query = query.eq('status', status)
      return query.order('requested_at', { ascending: false }).order('id', { ascending: false })
    }

    try {
      const { rows, total } = await runCountedPage<FellowRequestRow>(
        () => build() as unknown as RangeableCountQuery,
        from,
        to
      )
      const items = rows.length > 0 ? await this.toQueueItems(supabase, rows) : []
      return { items, total, page, pageSize, failed: false }
    } catch (err) {
      console.warn('[FellowRequestAdminService] getQueuePage failed:', err)
      return { items: [], total: 0, page, pageSize, failed: true }
    }
  }

  /** Adds eligibility/readiness context to request rows: one batched users and capstones read. */
  private static async toQueueItems(
    supabase: ReturnType<typeof createServiceRoleClient>,
    rows: FellowRequestRow[]
  ): Promise<AdminFellowRequestItem[]> {
    const userIds = Array.from(new Set(rows.map((r) => r.user_id)))
    // Never rejects: a history failure degrades to empty histories inside the loader.
    const historyPromise = this.loadFellowHistory(supabase, userIds)

    const [usersRes, capstonesRes] = await Promise.all([
      (supabase.from('users') as unknown as DBChain)
        .select('id, name, username, email, bio, avatar_url, linkedin_url, github_url, website_url, is_portfolio_public, is_fellow')
        .in('id', userIds) as unknown as Promise<{
        data: Array<{
          id: string
          name: string | null
          username: string | null
          email: string | null
          bio: string | null
          avatar_url: string | null
          linkedin_url: string | null
          github_url: string | null
          website_url: string | null
          is_portfolio_public: boolean
          is_fellow: boolean
        }> | null
        error: unknown
      }>,
      (supabase.from('capstone_submissions') as unknown as DBChain)
        .select('user_id, is_public')
        .in('user_id', userIds)
        .eq('is_public', true) as unknown as Promise<{ data: Array<{ user_id: string }> | null; error: unknown }>,
    ])
    if (usersRes.error || capstonesRes.error) {
      console.warn('[FellowRequestAdminService] Request details could not be read:', usersRes.error ?? capstonesRes.error)
    }
    const isUserKnown = !usersRes.error
    const isReadinessKnown = isUserKnown && !capstonesRes.error

    const historyByUser = await historyPromise

    const userMap = new Map((usersRes.data || []).map((u) => [u.id, u]))
    const publicCapstoneCounts = new Map<string, number>()
    for (const row of capstonesRes.data || []) {
      publicCapstoneCounts.set(row.user_id, (publicCapstoneCounts.get(row.user_id) || 0) + 1)
    }

    return rows.map((row) => {
      const user = userMap.get(row.user_id)
      const readiness = calculatePortfolioReadiness({
        name: user?.name,
        username: user?.username,
        bio: user?.bio,
        avatarUrl: user?.avatar_url,
        linkedinUrl: user?.linkedin_url,
        githubUrl: user?.github_url,
        websiteUrl: user?.website_url,
        isPortfolioPublic: user?.is_portfolio_public,
        publicCapstonesCount: publicCapstoneCounts.get(row.user_id) || 0,
      })

      return {
        id: row.id,
        userId: row.user_id,
        userName: user?.name || user?.username || 'Learner',
        username: user?.username ?? null,
        email: user?.email ?? null,
        status: row.status as FellowRequestRowStatus,
        requestedAt: row.requested_at,
        reviewedBy: row.reviewed_by,
        reviewedAt: row.reviewed_at,
        rejectionReason: row.rejection_reason,
        isEligible: isReadinessKnown ? isFellowEligible(readiness) : null,
        isPortfolioPublic: isUserKnown ? Boolean(user?.is_portfolio_public) : null,
        readinessCompletedCount: isReadinessKnown ? readiness.completedCount : null,
        readinessTotalCount: readiness.totalCount,
        isFellow: isUserKnown ? Boolean(user?.is_fellow) : null,
        lookupFailed: !isReadinessKnown,
        history: historyByUser.get(row.user_id) ?? [],
      }
    })
  }

  /**
   * Builds each user's Fellow history (admin R6 C4) from three sources, each read once per
   * chunk of user ids with `.in()`: every fellow_requests row, the admin grant/revoke audit
   * entries, and the fellow-granted celebration notifications. Best-effort: on any read
   * failure every user gets an empty history and the queue still renders.
   */
  private static async loadFellowHistory(
    supabase: ReturnType<typeof createServiceRoleClient>,
    userIds: string[]
  ): Promise<Map<string, FellowHistoryEvent[]>> {
    const byUser = new Map<string, FellowHistoryEvent[]>()
    if (userIds.length === 0) return byUser
    const push = (userId: string, event: FellowHistoryEvent) => {
      const list = byUser.get(userId)
      if (list) list.push(event)
      else byUser.set(userId, [event])
    }

    try {
      for (let i = 0; i < userIds.length; i += HISTORY_CHUNK) {
        const chunk = userIds.slice(i, i + HISTORY_CHUNK)
        const [requestsRes, auditRes, celebrationsRes] = (await Promise.all([
          (supabase.from('fellow_requests') as unknown as DBChain)
            .select('id, user_id, status, requested_at, reviewed_at, rejection_reason')
            .in('user_id', chunk)
            .order('requested_at', { ascending: true })
            .limit(HISTORY_ROW_LIMIT),
          (supabase.from('admin_audit_logs') as unknown as DBChain)
            .select('target_id, action, admin_email, created_at')
            .eq('target_resource', 'user')
            .in('action', [...FELLOW_AUDIT_ACTIONS])
            .in('target_id', chunk)
            .order('created_at', { ascending: true })
            .limit(HISTORY_ROW_LIMIT),
          (supabase.from('in_app_notifications') as unknown as DBChain)
            .select('user_id, idempotency_key, is_read, created_at')
            .in('user_id', chunk)
            .like('idempotency_key', `${FELLOW_CELEBRATION_KEY_PREFIX}%`)
            .order('created_at', { ascending: true })
            .limit(HISTORY_ROW_LIMIT),
        ])) as Array<{ data: unknown; error: unknown }>

        for (const res of [requestsRes, auditRes, celebrationsRes]) {
          if (res.error) throw res.error
        }

        for (const r of (requestsRes.data || []) as Array<Omit<FellowRequestRow, 'reviewed_by'>>) {
          push(r.user_id, {
            kind: 'request',
            at: r.requested_at,
            requestId: r.id,
            status: r.status as FellowRequestRowStatus,
            reviewedAt: r.reviewed_at,
            rejectionReason: r.rejection_reason,
          })
        }
        for (const a of (auditRes.data || []) as AuditLogRow[]) {
          if (!a.target_id) continue
          push(a.target_id, {
            kind: a.action === 'grant_fellow_status' ? 'admin_grant' : 'admin_revoke',
            at: a.created_at,
            adminEmail: a.admin_email ?? null,
          })
        }
        for (const c of (celebrationsRes.data || []) as CelebrationRow[]) {
          if (!c.idempotency_key?.startsWith(FELLOW_CELEBRATION_KEY_PREFIX)) continue
          push(c.user_id, { kind: 'celebration', at: c.created_at, seen: Boolean(c.is_read) })
        }
      }
    } catch (err) {
      console.warn('[FellowRequestAdminService] Fellow history read failed:', err)
      return new Map()
    }

    for (const [userId, events] of byUser) byUser.set(userId, sortFellowHistory(events))
    return byUser
  }

  /**
   * Approves or rejects a pending Fellow request.
   *
   * The request is claimed first, by an update that only matches while it is still pending, so
   * of two admins deciding at once exactly one grants or notifies; the other gets the decision
   * that was made. The audit row comes next, and only then the grant or the notice. If either
   * of those two steps fails, the request goes back to pending.
   *
   * Approval reuses `AdminConsoleService.toggleUserFellowStatus`, which also announces it
   * (`fellow.granted`, in-app and email), so only a rejection sends its own message here.
   *
   * Throws a 409 `PublicError` for a rejection of someone who is a Fellow already: they would be
   * told they were not approved while the title stays on their portfolio.
   */
  public static async reviewRequest(
    adminUserId: string,
    adminEmail: string,
    requestId: string,
    decision: 'approved' | 'rejected',
    rejectionReason?: string
  ): Promise<FellowReviewOutcome> {
    const supabase = createServiceRoleClient()
    const requests = () => supabase.from('fellow_requests') as unknown as DBChain

    const { data, error: readError } = await requests().select('id, user_id, status').eq('id', requestId).maybeSingle()
    if (readError) return { status: 'failed' }
    const request = data as Pick<FellowRequestRow, 'id' | 'user_id' | 'status'> | null
    if (!request) return { status: 'not_found' }
    if (request.status !== 'pending') return { status: 'conflict', currentStatus: request.status }

    if (decision === 'approved') {
      const { data: learner, error } = await (supabase.from('users') as unknown as DBChain)
        .select('is_portfolio_public, is_fellow')
        .eq('id', request.user_id)
        .maybeSingle()
      if (error) return { status: 'failed' }
      const { is_portfolio_public: isPublic, is_fellow: isFellow } = (learner ?? {}) as {
        is_portfolio_public?: boolean
        is_fellow?: boolean
      }
      // A current Fellow gains nothing here. Approving only takes the request out of the queue.
      if (!isPublic && !isFellow) return { status: 'portfolio_private' }
    }

    if (decision === 'rejected') {
      const { data: learner, error } = await (supabase.from('users') as unknown as DBChain)
        .select('is_fellow')
        .eq('id', request.user_id)
        .maybeSingle()
      if (error) return { status: 'failed' }
      if ((learner as { is_fellow?: boolean } | null)?.is_fellow) {
        throw new PublicError(
          'This person is already a PM Fellow, so the request cannot be declined. Approve it to close it, or remove the Fellow title first.',
          { status: 409, code: 'ALREADY_FELLOW' }
        )
      }
    }

    const reason = decision === 'rejected' ? rejectionReason?.trim() || null : null
    const reviewedAt = new Date().toISOString()
    const { data: claimed, error: claimError } = await requests()
      .update({ status: decision, reviewed_by: adminUserId, reviewed_at: reviewedAt, rejection_reason: reason })
      .eq('id', requestId)
      .eq('status', 'pending')
      .select('id')
    if (claimError) return { status: 'failed' }
    if (!Array.isArray(claimed) || claimed.length === 0) {
      const { data: latest } = await requests().select('status').eq('id', requestId).maybeSingle()
      const currentStatus = (latest as { status: string } | null)?.status
      return currentStatus ? { status: 'conflict', currentStatus } : { status: 'not_found' }
    }

    const audit = { userId: request.user_id, decision }
    if (!(await logAdminActionStrict(adminUserId, adminEmail, `fellow_request_${decision}`, 'fellow_request', requestId, audit))) {
      await this.releaseClaim(requests, requestId, reviewedAt)
      return { status: 'not_recorded' }
    }
    if (decision === 'approved' && !(await this.grantFellowStatus(request.user_id))) {
      await this.releaseClaim(requests, requestId, reviewedAt)
      await logAdminAction(adminUserId, adminEmail, 'fellow_request_undone', 'fellow_request', requestId, audit)
      return { status: 'failed' }
    }
    if (decision === 'rejected') await this.notifyRejected(request.user_id, requestId, reason)
    return { status: 'ok' }
  }

  /**
   * Gives the title by approving the request this person has waiting, so it does not stay in the
   * queue after they became a Fellow. Null when nothing is waiting (at most one can be, a unique
   * index sees to that): then nothing was done and the caller grants the title itself.
   */
  public static async approveWaitingRequest(
    adminUserId: string,
    adminEmail: string,
    userId: string
  ): Promise<FellowReviewOutcome | null> {
    const { data, error } = await (createServiceRoleClient().from('fellow_requests') as unknown as DBChain)
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'pending')
      .maybeSingle()
    if (error) return { status: 'failed' }
    const waiting = data as { id: string } | null
    return waiting ? this.reviewRequest(adminUserId, adminEmail, waiting.id, 'approved') : null
  }

  private static async grantFellowStatus(userId: string): Promise<boolean> {
    try {
      return await AdminConsoleService.toggleUserFellowStatus(userId, true)
    } catch (err) {
      console.error('[FellowRequestAdminService] Fellow status could not be granted:', err)
      return false
    }
  }

  /** Puts a claimed request back in the queue, unless someone changed it since. */
  private static async releaseClaim(requests: () => DBChain, requestId: string, claimedAt: string): Promise<void> {
    const { error } = await requests()
      .update({ status: 'pending', reviewed_by: null, reviewed_at: null, rejection_reason: null })
      .eq('id', requestId)
      .eq('reviewed_at', claimedAt)
    if (!error) return
    await logAdminRouteFailure({
      operation: 'admin.fellow_requests.release',
      summary: 'A Fellow request is marked approved but the learner has no Fellow status',
      error,
    })
  }

  /** Best effort: a notification that fails never fails the decision. */
  private static async notifyRejected(userId: string, requestId: string, reason: string | null): Promise<void> {
    try {
      await createInAppNotification({
        userId,
        category: 'achievements',
        title: 'Fellow request update',
        body: `Your PM Fellow request was not approved${reason ? `: ${reason}` : '.'}`,
        actionUrl: '/settings',
        priority: 'medium',
        idempotencyKey: `fellow-request-rejected-${requestId}`,
      })
    } catch (err) {
      console.warn('[FellowRequestAdminService] Rejection notice failed:', err)
    }
  }
}
