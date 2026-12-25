import nextPackage from 'next/package.json'
import { capstoneOgCardPaths, portfolioOgCardPaths } from '@/lib/og/revalidate-capstone-cards'
import { revalidateLearner } from '@/lib/learner-revalidate'
import { buildIlikeOrFilter } from './search-filter'
import { createServiceRoleClient } from '../supabase'
import { POSTGREST_PAGE_SIZE, unwrapMaybe, unwrapRows, type Db } from '@/lib/db'
import { fetchAllRows } from '@/lib/db/pagination'
import { isTestCertificateCode } from '@/lib/certificates'
import { listFeatureFlags, type AdminFeatureFlag } from './feature-flags'
import { fetchCurriculumData } from '../lesson-loader'
import { getCapstoneDefinition } from '@/config/capstones'
import { calculatePortfolioReadiness, calculatePortfolioVerification, type PortfolioVerificationOverride } from '@/lib/portfolio-readiness'
import {
  buildModuleProgress,
  buildUserActivityTimeline,
  clampPct,
  computeProgressPct,
  computeQuizAvgScore,
  summarizeQuizzes,
  TOTAL_LESSONS,
} from './users-aggregation'
import { applyUserFilters } from './user-filter-query'
import { fetchActiveUsers } from './analytics-rpc'
import { readCount } from './count-rows'
import { startOfLastDays } from './dashboard-aggregation'
import { formatNumber } from './format'
import type {
  AdminAttentionItem,
  AdminSystemHealth,
  AdminUserListRow,
  AdminUserDetail,
  AdminUserFilters,
  AdminUserListResult,
  AdminUsersKpis,
  AdminEmailQueueOverview,
} from './types'
import { buildAttentionItems, buildNavBadges, loadOpsSignals, overallHealth, type HealthStatus } from './ops-signals'
import type { FellowGrantedPayload } from '@/lib/notifications/events/types'
import { BRAND } from '@/lib/brand'

/** Live counts surfaced to the console shell (sidebar badges + header status). */
export interface AdminConsoleShellContext {
  /** Badge counts keyed by sidebar href. */
  badges: Record<string, number>
  /** Sources with something waiting, most urgent first (the bell list). */
  attentionItems: AdminAttentionItem[]
  attentionTotal: number
  /** A count could not be read, so the list may be missing something. */
  attentionIncomplete: boolean
  /** Overall platform status, from the same rules as the System page. */
  systemStatus: HealthStatus
  /** False when the builder tables do not exist, so the sidebar hides Builders. */
  buildersAvailable: boolean
}

/** The badge for finishing the whole course: its current key and the one from before the rename. */
const COMPLETION_BADGE_KEYS = ['pm_academy_graduate', 'cpo_completion']

/**
 * The `fellow.granted` event id for one grant: `fellow-granted-<userId>-<grant epoch ms>`. One per
 * grant, so a re-grant after a revoke is a new event; the in-app row, the email and the
 * celebration are all keyed by it.
 */
export const fellowGrantedEventId = (userId: string, grantedAt: string): string =>
  `fellow-granted-${userId}-${Date.parse(grantedAt)}`

async function findUserIdsBySearch(supabase: Db, search: string): Promise<string[]> {
  const rows = await fetchAllRows<{ id: string }>((from, to) =>
    supabase
      .from('users')
      .select('id')
      .or(buildIlikeOrFilter(['name', 'email', 'username'], search))
      .order('id')
      .range(from, to)
  )
  return rows.map((row) => row.id)
}

async function countCompletedLessons(supabase: Db, userIds: string[]): Promise<Map<string, number>> {
  const rows = await fetchAllRows<{ user_id: string }>((from, to) =>
    supabase
      .from('user_lesson_progress')
      .select('user_id')
      .eq('status', 'completed')
      .in('user_id', userIds)
      .order('user_id')
      .order('lesson_id')
      .range(from, to)
  )
  const counts = new Map<string, number>()
  for (const { user_id } of rows) counts.set(user_id, (counts.get(user_id) ?? 0) + 1)
  return counts
}

/** When each person last earned XP. Anyone still missing after a full page is asked for again. */
async function findLastActive(supabase: Db, userIds: string[]): Promise<Map<string, string>> {
  const lastActive = new Map<string, string>()
  let remaining = userIds
  while (remaining.length > 0) {
    const rows = unwrapRows(
      await supabase
        .from('xp_events')
        .select('user_id, created_at')
        .in('user_id', remaining)
        .order('created_at', { ascending: false })
        .limit(POSTGREST_PAGE_SIZE),
      'xp_events'
    )
    for (const row of rows) {
      if (row.user_id && !lastActive.has(row.user_id)) lastActive.set(row.user_id, row.created_at)
    }
    if (rows.length < POSTGREST_PAGE_SIZE) break
    remaining = remaining.filter((id) => !lastActive.has(id))
  }
  return lastActive
}

async function findGraduates(supabase: Db, userIds: string[]): Promise<Set<string>> {
  const badges = unwrapRows(await supabase.from('badges').select('id').in('key', COMPLETION_BADGE_KEYS), 'badges')
  if (badges.length === 0) return new Set()
  const holders = unwrapRows(
    await supabase
      .from('user_badges')
      .select('user_id')
      .in('badge_id', badges.map((badge) => badge.id))
      .in('user_id', userIds),
    'user_badges'
  )
  return new Set(holders.map((row) => row.user_id))
}

const normalizeEmail = (email: string) => email.trim().toLowerCase()

/** Addresses that unsubscribed or bounced, lowercased. */
async function findSuppressedEmails(supabase: Db, emails: string[]): Promise<Set<string>> {
  const rows = unwrapRows(
    await supabase.from('email_suppressions').select('email').in('email', emails.map(normalizeEmail)),
    'email_suppressions'
  )
  return new Set(rows.map((row) => normalizeEmail(row.email)))
}

export class AdminConsoleService {
  /** Database status and latency, with the environment details the System page prints. */
  public static async getSystemHealth(): Promise<AdminSystemHealth> {
    const signals = await loadOpsSignals()
    const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || 'development'
    return {
      status: signals.databaseReachable ? 'healthy' : 'down',
      databaseLatencyMs: signals.databaseLatencyMs ?? -1,
      queuePendingItemsCount: signals.queue?.pending ?? 0,
      failedNotifications24h: signals.email?.failed24h ?? 0,
      lastCheckedAt: signals.checkedAt,
      environment,
      nextVersion: `Next.js ${nextPackage.version}`,
    }
  }

  /**
   * What the console shell shows on every page: sidebar badges, the bell list and the header
   * status. Reads the shared signals (lib/admin/ops-signals.ts), so the numbers always match
   * the dashboard and the System page. Never throws.
   */
  public static async getConsoleShellContext(): Promise<AdminConsoleShellContext> {
    const signals = await loadOpsSignals()
    const items = buildAttentionItems(signals).filter((item) => item.count !== 0)
    return {
      badges: buildNavBadges(signals),
      attentionItems: items,
      attentionTotal: items.reduce((sum, item) => sum + (item.count ?? 0), 0),
      attentionIncomplete: signals.partial,
      systemStatus: overallHealth(signals),
      buildersAvailable: signals.buildersAvailable,
    }
  }

  /**
   * One page of people for the Users workspace, matching the filters and the search.
   *
   * Uses the same filter rules as email broadcasts, except that people whose address is
   * unsubscribed or bounced stay in the list, marked with `isEmailSuppressed`.
   */
  public static async getUsersOverview(
    limit = 50,
    search = '',
    filters: AdminUserFilters = {},
    page = 1,
    supabaseClient?: unknown
  ): Promise<AdminUserListResult> {
    try {
      const supabase = (supabaseClient as Db | undefined) ?? createServiceRoleClient()
      const searchedIds = search.trim() ? await findUserIdsBySearch(supabase, search) : null
      const { userIds: pageIds, total } = await applyUserFilters(
        searchedIds
          ? { ...filters, userIds: filters.userIds?.filter((id) => searchedIds.includes(id)) ?? searchedIds }
          : filters,
        { page, pageSize: limit, supabaseClient: supabase, includeSuppressed: true }
      )
      if (pageIds.length === 0) return { users: [], total }

      const rows = unwrapRows(
        await supabase
          .from('users')
          .select('id, email, name, username, is_admin, total_xp, level, current_streak, is_portfolio_public, created_at')
          .in('id', pageIds),
        'users'
      )
      const [completed, lastActive, graduates, suppressed] = await Promise.all([
        countCompletedLessons(supabase, pageIds),
        findLastActive(supabase, pageIds),
        findGraduates(supabase, pageIds),
        findSuppressedEmails(supabase, rows.map((row) => row.email)),
      ])

      const position = new Map(pageIds.map((id, index) => [id, index]))
      const users: AdminUserListRow[] = rows
        .sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))
        .map((row) => ({
          id: row.id,
          email: row.email,
          fullName: row.name || row.email.split('@')[0] || 'Learner',
          username: row.username,
          role: row.is_admin ? 'Admin' : 'Learner',
          isAdmin: Boolean(row.is_admin),
          isEmailSuppressed: suppressed.has(normalizeEmail(row.email)),
          totalXp: row.total_xp ?? 0,
          level: row.level ?? 1,
          streakDays: row.current_streak ?? 0,
          hasPublicPortfolio: Boolean(row.is_portfolio_public),
          progressPct: computeProgressPct(completed.get(row.id) ?? 0, graduates.has(row.id)),
          createdAt: row.created_at,
          lastActiveAt: lastActive.get(row.id) ?? null,
        }))
      return { users, total }
    } catch (err) {
      console.warn('[AdminConsoleService] getUsersOverview failed:', err)
      return { users: [], total: 0, failed: true }
    }
  }

  /** Everyone who signed up, or null when that could not be read. */
  public static async countUsers(): Promise<number | null> {
    try {
      return readCount(await createServiceRoleClient().from('users').select('id', { count: 'exact', head: true }), 'users')
    } catch (err) {
      console.warn('[AdminConsoleService] countUsers failed:', err)
      return null
    }
  }

  /**
   * The numbers at the top of the Users workspace. Each is `null` when it could not be read,
   * so the page can say so instead of showing zero.
   */
  public static async getUsersKpis(): Promise<AdminUsersKpis> {
    const dayMs = 24 * 60 * 60 * 1000
    const now = Date.now()
    try {
      const supabase = createServiceRoleClient()
      const [totalUsers, activeUsers, signups, completedLessons] = await Promise.all([
        AdminConsoleService.countUsers(),
        fetchActiveUsers(supabase, startOfLastDays(30).toISOString(), new Date(now).toISOString()),
        supabase
          .from('users')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', new Date(now - dayMs).toISOString()),
        supabase.from('user_lesson_progress').select('user_id', { count: 'exact', head: true }).eq('status', 'completed'),
      ])
      for (const { error } of [signups, completedLessons]) {
        if (error) console.warn('[AdminConsoleService] getUsersKpis count failed:', error.message)
      }

      const lessons = completedLessons.error ? null : completedLessons.count
      return {
        totalUsers,
        activeLearners30d: activeUsers ? activeUsers.active.size : null,
        newSignups24h: signups.error ? null : signups.count,
        avgCourseProgressPct:
          totalUsers === null || lessons === null ? null : clampPct((lessons / (Math.max(1, totalUsers) * TOTAL_LESSONS)) * 100),
      }
    } catch (err) {
      console.warn('[AdminConsoleService] getUsersKpis failed:', err)
      return { totalUsers: null, activeLearners30d: null, newSignups24h: null, avgCourseProgressPct: null }
    }
  }

  /**
   * Everything the user drawer shows. `null` means there is no such person; a failed read
   * throws, so it is never shown as "not found" or as a zero.
   */
  public static async getUserDetailData(userId: string): Promise<AdminUserDetail | null> {
    const supabase = createServiceRoleClient()

    const userRes = await supabase
      .from('users')
      .select(
        'email, name, username, is_admin, is_fellow, total_xp, level, current_streak, is_portfolio_public, goal, timezone, auth_provider, created_at, bio, avatar_url, linkedin_url, github_url, website_url, portfolio_verification_override'
      )
      .eq('id', userId)
      .maybeSingle()
    const u = unwrapMaybe(userRes, 'users')

    let authUser: {
      email?: string
      email_confirmed_at?: string | null
      created_at: string
      user_metadata?: { full_name?: string; name?: string }
    } | null = null
    try {
      authUser = (await supabase.auth.admin.getUserById(userId)).data.user
    } catch (err) {
      console.warn('[AdminConsoleService] sign-in lookup failed:', err)
    }

    if (!u && !authUser) return null

    const email = u?.email || authUser?.email || ''
    const curriculum = (await fetchCurriculumData())?.lessons ?? []
    const lessonTitleById = new Map(curriculum.map((l) => [l.id, l.title]))
    const lessonTitle = (id: string) => lessonTitleById.get(id) || id

    // ── Parallel data fetches for every tab ──────────────────────────────────
    const [
      lessonRes,
      quizRows,
      capstoneRes,
      certRes,
      badgeRes,
      reflectionRes,
      srsCountRes,
      emailRes,
      notifRes,
      contactRes,
      lastActiveRes,
      referralsRes,
    ] = await Promise.all([
      supabase
        .from('user_lesson_progress')
        .select('lesson_id, status, completed_at')
        .eq('user_id', userId),
      fetchAllRows<{ lesson_id: string; is_correct: boolean; attempted_at: string }>((from, to) =>
        supabase
          .from('quiz_attempts')
          .select('lesson_id, is_correct, attempted_at')
          .eq('user_id', userId)
          .order('id')
          .range(from, to)
      ),
      supabase
        .from('capstone_submissions')
        .select('id, module_slug, status, is_public, submitted_at')
        .eq('user_id', userId)
        // Saving a draft also sets `submitted_at`, so the status decides.
        .neq('status', 'draft')
        .order('submitted_at', { ascending: false }),
      supabase
        .from('certificates')
        .select('id, certificate_code, type, issued_at')
        .eq('user_id', userId)
        .order('issued_at', { ascending: false }),
      supabase
        .from('user_badges')
        .select('badge_id, earned_at')
        .eq('user_id', userId)
        .order('earned_at', { ascending: false }),
      supabase
        .from('reflections')
        .select('id, lesson_id, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('user_flashcard_srs')
        // No `id` column here (the key is user_id + flashcard_id).
        .select('user_id', { count: 'exact', head: true })
        .eq('user_id', userId),
      supabase
        .from('email_queue')
        .select('id, template_key, status, created_at')
        .eq('to_email', email)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('in_app_notifications')
        .select('id, title, category, is_read, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('contact_messages')
        .select('id, subject, category, status, created_at')
        // Quoted: a comma in the address must not start a new condition.
        .or(`user_id.eq.${userId},email.eq."${email.replace(/[\\"]/g, '\\$&')}"`)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('xp_events')
        .select('created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('referrals')
        .select('id', { count: 'exact', head: true })
        .eq('referrer_id', userId),
    ])

    const flashcardsInReview = readCount(srsCountRes, 'user_flashcard_srs')
    const referralsCount = readCount(referralsRes, 'referrals')
    const lessonRows = unwrapRows(lessonRes, 'user_lesson_progress')
    const capstoneRows = unwrapRows(capstoneRes, 'capstone_submissions')
    const certRows = unwrapRows(certRes, 'certificates')
    const badgeRows = unwrapRows(badgeRes, 'user_badges')
    const reflectionRows = unwrapRows(reflectionRes, 'reflections')
    const emailRows = unwrapRows(emailRes, 'email_queue')
    const notificationRows = unwrapRows(notifRes, 'in_app_notifications')
    const contactRows = unwrapRows(contactRes, 'contact_messages')
    const lastActiveAt = unwrapMaybe(lastActiveRes, 'xp_events')?.created_at ?? null

    const completedLessonIds = new Set(lessonRows.filter((l) => l.status === 'completed').map((l) => l.lesson_id))
    const completedCount = completedLessonIds.size
    const badgeMeta =
      badgeRows.length === 0
        ? []
        : unwrapRows(
            await supabase
              .from('badges')
              .select('id, key, name, description, icon')
              .in('id', badgeRows.map((b) => b.badge_id)),
            'badges'
          )
    const badgeMetaById = new Map(badgeMeta.map((b) => [b.id, b]))
    const hasCompletionBadge = badgeMeta.some((b) => COMPLETION_BADGE_KEYS.includes(b.key))

    // ── Activity timeline (union across event tables) ────────────────────────
    const activity = buildUserActivityTimeline([
      ...lessonRows
        .filter((l) => l.status === 'completed' && l.completed_at)
        .map((l) => ({
          type: 'lesson_completed' as const,
          label: 'Completed lesson',
          detail: lessonTitle(l.lesson_id),
          timestamp: l.completed_at,
        })),
      ...summarizeQuizzes(quizRows).map((q) => ({
        type: 'quiz_attempted' as const,
        label: 'Answered a quiz',
        detail: `${lessonTitle(q.lessonId)}: ${formatNumber(q.correct)} of ${formatNumber(q.answered)} correct`,
        timestamp: q.lastAnsweredAt,
      })),
      ...badgeRows.map((b) => ({
        type: 'badge_earned' as const,
        label: 'Earned badge',
        detail: badgeMetaById.get(b.badge_id)?.name || b.badge_id,
        timestamp: b.earned_at,
      })),
      ...certRows.map((c) => ({
        type: 'certificate_issued' as const,
        label: isTestCertificateCode(c.certificate_code) ? 'Test certificate issued' : 'Certificate issued',
        detail: c.certificate_code,
        timestamp: c.issued_at,
      })),
      ...reflectionRows.map((r) => ({
        type: 'reflection_created' as const,
        label: 'Created reflection',
        detail: lessonTitle(r.lesson_id),
        timestamp: r.created_at,
      })),
      ...capstoneRows.map((c) => ({
        type: 'capstone_submitted' as const,
        label: 'Submitted capstone',
        detail: getCapstoneDefinition(c.module_slug)?.moduleTitle || c.module_slug,
        timestamp: c.submitted_at,
      })),
    ])

    const courseProgressPct = computeProgressPct(completedCount, hasCompletionBadge)
    const portfolioUrl = u?.is_portfolio_public && u?.username ? `/p/${u.username}` : null

    // Portfolio Verification — reuses the same eligibility computation as the
    // public portfolio page / Settings, not a duplicate calculation.
    const publicCapstonesCountForVerification = capstoneRows.filter((c) => c.is_public).length
    const portfolioVerificationOverride = (u?.portfolio_verification_override ?? null) as PortfolioVerificationOverride
    const portfolioReadinessForVerification = calculatePortfolioReadiness({
      name: u?.name,
      username: u?.username,
      bio: u?.bio,
      avatarUrl: u?.avatar_url,
      linkedinUrl: u?.linkedin_url,
      githubUrl: u?.github_url,
      websiteUrl: u?.website_url,
      isPortfolioPublic: u?.is_portfolio_public,
      publicCapstonesCount: publicCapstonesCountForVerification,
    })
    const portfolioVerification = calculatePortfolioVerification(
      portfolioReadinessForVerification,
      { linkedinUrl: u?.linkedin_url, githubUrl: u?.github_url, websiteUrl: u?.website_url },
      portfolioVerificationOverride
    )

    return {
      id: userId,
      email,
      fullName: u?.name || authUser?.user_metadata?.full_name || authUser?.user_metadata?.name || email.split('@')[0],
      username: u?.username || null,
      role: u?.is_admin ? 'Admin' : 'Learner',
      isAdmin: Boolean(u?.is_admin),
      isFellow: Boolean(u?.is_fellow),
      isPortfolioVerified: portfolioVerification.isVerified,
      portfolioVerificationOverride,
      totalXp: u?.total_xp || 0,
      level: u?.level || 1,
      streakDays: u?.current_streak || 0,
      hasPublicPortfolio: Boolean(u?.is_portfolio_public),
      progressPct: courseProgressPct,
      createdAt: u?.created_at || authUser?.created_at || new Date().toISOString(),
      lastActiveAt,
      lessonsCompleted: completedCount,
      capstonesSubmitted: capstoneRows.length,
      certificatesCount: certRows.filter((c) => !isTestCertificateCode(c.certificate_code)).length,
      referralsCount,
      goal: u?.goal ?? undefined,
      kpis: {
        level: u?.level || 1,
        xp: u?.total_xp || 0,
        streakDays: u?.current_streak || 0,
        courseProgressPct,
      },
      learning: {
        courseProgressPct,
        lessonsCompleted: completedCount,
        lessonsTotal: TOTAL_LESSONS,
        questionsAnswered: quizRows.length,
        quizAvgScore: computeQuizAvgScore(quizRows),
        flashcardsInReview,
        modules: buildModuleProgress(completedLessonIds, curriculum),
      },
      activity,
      achievements: {
        badges: badgeRows.map((b) => {
          const meta = badgeMetaById.get(b.badge_id)
          return {
            id: b.badge_id,
            key: meta?.key || b.badge_id,
            name: meta?.name || b.badge_id,
            description: meta?.description || '',
            icon: meta?.icon || 'Award',
            earnedAt: b.earned_at,
          }
        }),
        certificates: certRows.map((c) => ({
          id: c.id,
          code: c.certificate_code,
          type: c.type,
          issuedAt: c.issued_at,
          isTest: isTestCertificateCode(c.certificate_code),
        })),
        capstone: capstoneRows[0]
          ? {
              id: capstoneRows[0].id,
              moduleSlug: capstoneRows[0].module_slug,
              moduleTitle: getCapstoneDefinition(capstoneRows[0].module_slug)?.moduleTitle || capstoneRows[0].module_slug,
              status: capstoneRows[0].status,
              isPublic: capstoneRows[0].is_public,
              submittedAt: capstoneRows[0].submitted_at,
            }
          : null,
        capstones: capstoneRows.map((c) => ({
          id: c.id,
          moduleSlug: c.module_slug,
          moduleTitle: getCapstoneDefinition(c.module_slug)?.moduleTitle || c.module_slug,
          status: c.status,
          isPublic: c.is_public,
          submittedAt: c.submitted_at,
        })),
        portfolio: {
          hasPortfolio: Boolean(u?.is_portfolio_public),
          url: portfolioUrl,
          isPublic: Boolean(u?.is_portfolio_public),
        },
      },
      communications: {
        emails: emailRows.map((e) => ({
          id: e.id,
          templateKey: e.template_key,
          status: e.status,
          createdAt: e.created_at,
        })),
        notifications: notificationRows.map((n) => ({
          id: n.id,
          title: n.title,
          category: n.category,
          isRead: Boolean(n.is_read),
          createdAt: n.created_at,
        })),
        contacts: contactRows.map((c) => ({
          id: c.id,
          subject: c.subject,
          category: c.category,
          status: c.status,
          createdAt: c.created_at,
        })),
      },
      account: {
        email,
        verified: authUser ? Boolean(authUser.email_confirmed_at) : null,
        emailConfirmedAt: authUser?.email_confirmed_at ?? null,
        createdAt: u?.created_at || authUser?.created_at || new Date().toISOString(),
        lastActiveAt,
        role: u?.is_admin ? 'Admin' : 'Learner',
        isAdmin: Boolean(u?.is_admin),
        goal: u?.goal || null,
        timezone: u?.timezone || null,
        authProvider: u?.auth_provider || null,
      },
    }
  }

  /**
   * Toggles the admin status of a target user.
   *
   * Returns:
   * - 'updated' when a row matched and was written,
   * - 'not_found' when no users row has that id,
   * - 'last_admin' when the demotion would leave zero users with is_admin = true,
   * - 'failed' on any read or write error (fail closed: nothing is assumed written).
   *
   * Residual race: the last-admin check and the update are two statements, not one
   * transaction. Two admins demoting each other at the same moment can both pass the
   * check and leave zero admins. Recovery is the owner-run backfill snippet in
   * supabase/migrations/pending-approval/. Closing it fully needs a DB-side guard.
   *
   * Note: the `users` table has no `updated_at` column, so the update payload
   * only touches `is_admin` (writing `updated_at` would fail the whole update).
   */
  public static async toggleUserAdminRole(
    targetUserId: string,
    makeAdmin: boolean
  ): Promise<'updated' | 'not_found' | 'last_admin' | 'failed'> {
    const supabase = createServiceRoleClient()

    if (!makeAdmin) {
      type TargetChain = {
        select: (cols: string) => {
          eq: (col: string, val: string) => {
            maybeSingle: () => Promise<{ data: { id: string; is_admin: boolean | null } | null; error: unknown }>
          }
        }
      }
      const { data: target, error: targetError } = await (supabase.from('users') as unknown as TargetChain)
        .select('id, is_admin')
        .eq('id', targetUserId)
        .maybeSingle()
      if (targetError) return 'failed'
      if (!target) return 'not_found'

      if (target.is_admin === true) {
        type CountChain = {
          select: (cols: string, opts: { count: 'exact'; head: true }) => {
            eq: (col: string, val: boolean) => Promise<{ count: number | null; error: unknown }>
          }
        }
        const { count, error: countError } = await (supabase.from('users') as unknown as CountChain)
          .select('id', { count: 'exact', head: true })
          .eq('is_admin', true)
        if (countError || count === null) return 'failed'
        if (count <= 1) return 'last_admin'
      }
    }

    type DBUpdateChain = {
      update: (data: Record<string, unknown>) => {
        eq: (col: string, val: string) => {
          select: (cols: string) => Promise<{ data: Array<{ id: string }> | null; error: unknown }>
        }
      }
    }
    const { data, error } = await (supabase.from('users') as unknown as DBUpdateChain)
      .update({ is_admin: makeAdmin })
      .eq('id', targetUserId)
      .select('id')

    if (error) return 'failed'
    if (!data || data.length === 0) return 'not_found'
    return 'updated'
  }

  /**
   * Toggles the fellow status of a target user.
   *
   * Note: the `users` table has no `updated_at` column, so the update payload
   * only touches `is_fellow`.
   *
   * A real false → true transition dispatches `fellow.granted` (in-app + email). Every grant
   * path — the fellow-status route and Fellow request approval — runs
   * through here, so this is the single place that announces a grant. The transition is
   * detected atomically by the grant's conditional update (`WHERE is_fellow = false`), not by
   * the earlier read, so concurrent or retried grants announce it exactly once.
   */
  public static async toggleUserFellowStatus(targetUserId: string, isFellow: boolean): Promise<boolean> {
    const supabase = createServiceRoleClient()

    // Enforce public portfolio invariant: only public portfolios can be verified
    type FellowUserRow = {
      id: string
      username: string | null
      is_portfolio_public: boolean
      is_fellow?: boolean | null
      email?: string | null
      name?: string | null
    }
    type UserQueryChain = {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => Promise<{ data: FellowUserRow | null; error: unknown }>
        }
      }
    }
    const { data: userRow } = await (supabase.from('users') as unknown as UserQueryChain)
      .select('id, username, is_portfolio_public, is_fellow, email, name')
      .eq('id', targetUserId)
      .maybeSingle()

    if (!userRow) {
      return false
    }

    if (isFellow && !userRow.is_fellow && !userRow.is_portfolio_public) {
      throw new Error('Cannot verify a private portfolio. The user portfolio must be public.')
    }

    // `userRow.is_fellow` above is only a snapshot: two concurrent grants (a double click, a
    // retry) can both read `false`. So the transition itself is decided by the database — a
    // grant only updates a row that is still `is_fellow = false` (the column is NOT NULL) and
    // returns it, which makes exactly one caller the one that performed the false → true flip.
    let grantedNow = false
    if (isFellow) {
      type DBGrantChain = {
        update: (data: Record<string, unknown>) => {
          eq: (col: string, val: string) => {
            eq: (col: string, val: boolean) => {
              select: (cols: string) => Promise<{ data: Array<{ id: string }> | null; error: unknown }>
            }
          }
        }
      }
      const { data: grantedRows, error } = await (supabase.from('users') as unknown as DBGrantChain)
        .update({ is_fellow: true })
        .eq('id', targetUserId)
        .eq('is_fellow', false)
        .select('id')

      if (error) {
        return false
      }

      // Zero rows is not a failure: the user is already a Fellow (or a concurrent grant won),
      // so the requested end state holds and the action stays an idempotent success.
      grantedNow = Array.isArray(grantedRows) && grantedRows.length > 0
    } else {
      type DBUpdateChain = { update: (data: Record<string, unknown>) => { eq: (col: string, val: string) => Promise<{ error: unknown }> } }
      const { error } = await (supabase.from('users') as unknown as DBUpdateChain)
        .update({ is_fellow: false })
        .eq('id', targetUserId)

      if (error) {
        return false
      }
    }

    // Proactively revalidate public portfolio and OG social preview cards
    if (userRow.username) {
      try {
        // Learner pages and OG cards live on the learner site (admin split).
        await revalidateLearner({
          paths: [
            `/p/${userRow.username}`,
            ...portfolioOgCardPaths(userRow.username),
            ...capstoneOgCardPaths(userRow.username),
          ],
        })
      } catch {
        // revalidateLearner never throws; kept as a guard
      }
    }

    if (grantedNow) {
      await this.dispatchFellowGrantedNotification(userRow)
    }

    return true
  }

  /**
   * Dispatches `fellow.granted` to the newly granted learner. Failures are swallowed: a
   * notification problem must never fail the admin action.
   *
   * Only called by the caller whose conditional update performed the false → true flip, so
   * racing grants dispatch once. Each grant has its own event id (user + grant time), so a
   * re-grant after a revoke is announced again (in-app, email and celebration) while a retried
   * dispatch of the same grant stays deduplicated downstream (Growth R5 P1).
   */
  private static async dispatchFellowGrantedNotification(user: {
    id: string
    username: string | null
    is_portfolio_public: boolean
    email?: string | null
    name?: string | null
  }): Promise<void> {
    try {
      const { globalNotificationDispatcher } = await import('@/lib/notifications/dispatcher')
      const { initializeNotificationConnectors } = await import('@/lib/notifications/events/connectors')
      initializeNotificationConnectors()

      const origin = (process.env.LEARNER_SITE_URL || BRAND.siteUrl).replace(/\/$/, '')
      const grantedAt = new Date().toISOString()
      const payload: FellowGrantedPayload = {
        username: user.username,
        isPortfolioPublic: Boolean(user.is_portfolio_public),
        portfolioUrl: user.username ? `${origin}/p/${encodeURIComponent(user.username)}` : null,
        grantedAt,
      }

      const result = await globalNotificationDispatcher.dispatch({
        id: fellowGrantedEventId(user.id, grantedAt),
        event: 'fellow.granted',
        userId: user.id,
        userEmail: user.email || '',
        userName: user.name || user.username || 'Learner',
        userTimezone: 'UTC',
        priority: 'high',
        category: 'achievements',
        occurredAt: grantedAt,
        payload,
      })
      if (!result?.dispatched || (result.errors?.length ?? 0) > 0) {
        console.error('[AdminConsoleService] fellow.granted dispatch incomplete:', result?.errors)
      }
    } catch (err) {
      console.error('[AdminConsoleService] fellow.granted dispatch failed:', err)
    }
  }

  /**
   * Sets (or clears) the admin override for a user's Portfolio Verification.
   * Automatic eligibility (computed live from profile completeness) remains
   * the default source of truth — this override exists ONLY for admins to
   * force-verify or force-reject a specific portfolio. Passing `null` clears
   * the override and returns the portfolio to automatic evaluation. With `expected`, the
   * override the admin was looking at, nothing changes when it is no longer that.
   */
  public static async setPortfolioVerificationOverride(
    targetUserId: string,
    override: PortfolioVerificationOverride,
    expected?: PortfolioVerificationOverride
  ): Promise<{ status: 'ok' | 'failed' } | { status: 'conflict'; current: PortfolioVerificationOverride }> {
    const supabase = createServiceRoleClient()

    type UserQueryChain = {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => Promise<{
            data: { id: string; username: string | null; portfolio_verification_override: PortfolioVerificationOverride } | null
            error: unknown
          }>
        }
      }
    }
    const readUser = () =>
      (supabase.from('users') as unknown as UserQueryChain)
        .select('id, username, portfolio_verification_override')
        .eq('id', targetUserId)
        .maybeSingle()
    const { data: userRow } = await readUser()

    if (!userRow) {
      return { status: 'failed' }
    }

    let update = supabase.from('users').update({ portfolio_verification_override: override }).eq('id', targetUserId)
    if (expected === null) update = update.is('portfolio_verification_override', null)
    else if (expected) update = update.eq('portfolio_verification_override', expected)
    const { data: changed, error } = await update.select('id')

    if (error) {
      return { status: 'failed' }
    }
    if (changed.length === 0) {
      const { data: latest } = await readUser()
      return latest ? { status: 'conflict', current: latest.portfolio_verification_override } : { status: 'failed' }
    }

    if (userRow.username) {
      try {
        // Learner pages and OG cards live on the learner site (admin split).
        await revalidateLearner({
          paths: [
            `/p/${userRow.username}`,
            ...portfolioOgCardPaths(userRow.username),
            ...capstoneOgCardPaths(userRow.username),
          ],
        })
      } catch {
        // revalidateLearner never throws; kept as a guard
      }
    }

    return { status: 'ok' }
  }

  /** Email queue counts by status, all time, plus the ten newest rows. */
  public static async getEmailQueueOverview(): Promise<AdminEmailQueueOverview> {
    const supabase = createServiceRoleClient()
    const countOf = async (status: string) =>
      readCount(
        await supabase.from('email_queue').select('id', { count: 'exact', head: true }).eq('status', status),
        `email_queue ${status}`
      )
    try {
      const [pendingCount, processingCount, deliveredCount, failedCount, deadLetterCount, logs] = await Promise.all([
        countOf('pending'),
        countOf('processing'),
        countOf('delivered'),
        countOf('failed'),
        countOf('dead_letter'),
        supabase
          .from('email_queue')
          .select('id, to_email, template_key, status, created_at')
          .order('created_at', { ascending: false })
          .limit(10),
      ])
      if (logs.error) throw new Error(`email_queue recent rows: ${logs.error.message}`)

      const rows = (logs.data ?? []) as unknown as Array<{
        id: string
        to_email: string
        template_key: string
        status: string
        created_at: string
      }>
      return {
        pendingCount,
        processingCount,
        deliveredCount,
        failedCount,
        deadLetterCount,
        recentLogs: rows.map((row) => ({
          id: row.id,
          toEmail: row.to_email,
          templateKey: row.template_key,
          status: row.status,
          createdAt: row.created_at,
        })),
        failed: false,
      }
    } catch (err) {
      console.warn('[AdminConsoleService] getEmailQueueOverview failed:', err)
      return {
        pendingCount: 0,
        processingCount: 0,
        deliveredCount: 0,
        failedCount: 0,
        deadLetterCount: 0,
        recentLogs: [],
        failed: true,
      }
    }
  }

  /** The live feature flags. Throws when they cannot be read, so a default is never shown as live. */
  public static async getFeatureFlags(): Promise<AdminFeatureFlag[]> {
    return listFeatureFlags()
  }
}
