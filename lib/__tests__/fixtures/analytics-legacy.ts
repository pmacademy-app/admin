/**
 * The pre-R6 analytics reductions, kept as a test oracle.
 *
 * Before 20261012000001_admin_analytics_rpc.sql, AnalyticsService paged whole
 * tables into Node and reduced them here, in JS. Those reductions now run in
 * Postgres; admin-analytics-rpc-parity.test.ts seeds rows, runs this legacy
 * reductions over them, and checks the RPC-backed service returns the same thing.
 *
 * Only the reductions the service still takes from an RPC are kept. The funnel, levels, quiz
 * scores, capstones and comparison windows had wrong definitions and were replaced on purpose
 * (admin-analytics-service.test.ts, admin-learner-funnel.test.ts).
 * Do not "fix" anything here: its job is to stay what production used to do.
 */
import { buildStreakDistribution, computeModuleDropOffs } from '../../admin/analytics-aggregation'
import { getOrderedModuleSlugs } from '../../admin/curriculum-aggregation'
import { CURRICULUM_MODULE_META } from '../../admin/curriculum-meta'

import type { AdminModuleDropOff, AdminStreakBucket } from '../../admin/types'
import type { CurriculumEntry } from '@/types'

export interface LegacyUserRow {
  id: string
  created_at: string
  level?: number | null
  current_streak?: number | null
  is_portfolio_public?: boolean | null
}
export interface LegacyXpRow {
  user_id: string | null
  xp_amount: number
  source_type: string
  created_at: string
}
export interface LegacyLessonRow {
  user_id: string
  lesson_id: string
  status: string
  completed_at: string | null
}
export interface LegacyQuizRow {
  user_id: string | null
  is_correct: boolean
  attempted_at: string
}
export interface LegacyCapstoneRow {
  id: string
  user_id: string | null
  status: string
  submitted_at: string
}
export interface LegacyCertificateRow {
  id: string
  user_id: string
  issued_at: string
}

export interface LegacyTables {
  users: LegacyUserRow[]
  xp_events: LegacyXpRow[]
  user_lesson_progress: LegacyLessonRow[]
  quiz_attempts: LegacyQuizRow[]
  capstone_submissions: LegacyCapstoneRow[]
  certificates: LegacyCertificateRow[]
  user_badges: Array<{ id: string }>
  user_flashcard_srs: Array<{ user_id: string; flashcard_id: string }>
}

export interface LegacyModuleDef {
  slug: string
  title: string
  order: number
  lessonIds: string[]
}

const t = (iso: string) => new Date(iso).getTime()

/* ─── Per-scan reductions (one per RPC) ───────────────────────────────────── */

/** Scan #1: all users → totals and distributions. */
export function legacyUserStats(allUsersRows: LegacyUserRow[]): {
  totalUsers: number
  publicPortfolios: number
  streakDistribution: AdminStreakBucket[]
} {
  return {
    totalUsers: allUsersRows.length,
    publicPortfolios: allUsersRows.filter((u) => u.is_portfolio_public).length,
    streakDistribution: buildStreakDistribution(allUsersRows),
  }
}

/** Scan #6: every xp_event before the range → the "active before" set. */
export function legacyActiveBeforeSet(xpEvents: LegacyXpRow[], rangeStartIso: string): Set<string> {
  const xpEventsBeforeRange = xpEvents.filter((e) => t(e.created_at) < t(rangeStartIso))
  return new Set(xpEventsBeforeRange.map((e) => e.user_id).filter((id): id is string => Boolean(id)))
}

/** Scan #10: every completed lesson → drop-offs. */
export function legacyLessonStats(
  moduleDefs: LegacyModuleDef[],
  progress: LegacyLessonRow[],
  totalUsersCount: number
): AdminModuleDropOff[] {
  const allCompletedLessons = progress
    .filter((p) => p.status === 'completed')
    .map((p) => ({ user_id: p.user_id, lesson_id: p.lesson_id }))
  return computeModuleDropOffs(moduleDefs, allCompletedLessons, totalUsersCount)
}

/** Scan #17: every flashcard SRS row. */
export function legacyFlashcardStats(rows: Array<{ user_id: string }>): { total: number; distinctUsers: number } {
  return { total: rows.length, distinctUsers: new Set(rows.map((r) => r.user_id)).size }
}

/* ─── Module list the service sends to the lesson RPC ─────────────────────── */

export function legacyModuleDefs(lessons: CurriculumEntry[]): LegacyModuleDef[] {
  return getOrderedModuleSlugs(lessons).map((slug, idx) => {
    const meta = CURRICULUM_MODULE_META[slug]
    return {
      slug,
      title: meta?.name || slug,
      order: idx + 1,
      lessonIds: lessons.filter((l) => l.module === slug).map((l) => l.id),
    }
  })
}
