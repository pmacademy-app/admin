import { LEVEL_THRESHOLDS } from '@/lib/xp/xp'

import { clampPct } from './users-aggregation'
import { eachDay, inProgressFlag, toDateKey } from './dashboard-aggregation'
import type {
  AdminStreakBucket,
  AdminLevelDistribution,
  AdminXpSourceDistribution,
  AdminQuizPerformanceStats,
  AdminModuleDropOff,
  AdminDailyXpPoint,
  AdminDailyCertificatePoint,
  AdminDateRange,
} from './types'

/**
 * Pure aggregation helpers for the analytics pages.
 *
 * These functions contain NO database access — they transform raw row arrays
 * (xp events, user profiles, module progress) into analytics-ready shapes so
 * the math can be unit-tested in isolation. `AnalyticsService` fetches the rows.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * DAU / WAU / MAU — distinct learners with XP activity in the trailing
 * 24h / 7d / 30d windows ending at `now`.
 *
 * These are trailing-window snapshots (the standard definition) rather than
 * range-scoped counts, so they stay meaningful regardless of the selected
 * range preset. `xpEvents` should cover at least the last 30 days.
 */
export function computeActiveUserMetrics(
  xpEvents: Array<{ user_id: string; created_at: string | Date }>,
  now: Date = new Date()
): { dau: number; wau: number; mau: number } {
  const dauCutoff = now.getTime() - DAY_MS
  const wauCutoff = now.getTime() - 7 * DAY_MS
  const mauCutoff = now.getTime() - 30 * DAY_MS

  const dau = new Set<string>()
  const wau = new Set<string>()
  const mau = new Set<string>()

  for (const event of xpEvents) {
    const t = new Date(event.created_at).getTime()
    if (t >= dauCutoff) dau.add(event.user_id)
    if (t >= wauCutoff) wau.add(event.user_id)
    if (t >= mauCutoff) mau.add(event.user_id)
  }

  return { dau: dau.size, wau: wau.size, mau: mau.size }
}

/**
 * New vs returning learners among the active set.
 *
 * A learner is "returning" when they had XP activity before the selected
 * window; otherwise they are counted as new to the platform in this window.
 */
export function computeNewVsReturning(params: {
  activeUserIds: Set<string>
  usersActiveBeforeWindow: Set<string>
}): { newLearners: number; returningLearners: number } {
  let newLearners = 0
  let returningLearners = 0
  for (const userId of params.activeUserIds) {
    if (params.usersActiveBeforeWindow.has(userId)) returningLearners++
    else newLearners++
  }
  return { newLearners, returningLearners }
}

/** Streak buckets for the engagement histogram (fixed, ordered buckets). */
export const STREAK_BUCKETS: Array<{ bucket: string; min: number; max: number }> = [
  { bucket: '0 days', min: 0, max: 0 },
  { bucket: '1–3 days', min: 1, max: 3 },
  { bucket: '4–7 days', min: 4, max: 7 },
  { bucket: '8–14 days', min: 8, max: 14 },
  { bucket: '15–30 days', min: 15, max: 30 },
  { bucket: '30+ days', min: 31, max: Number.POSITIVE_INFINITY },
]

/**
 * Builds the streak-distribution histogram from user profiles.
 *
 * `current_streak` is read from the `users` table (denormalized by the streak
 * cron). Users with a null/undefined streak are counted in the "0 days" bucket.
 */
export function buildStreakDistribution(
  users: Array<{ current_streak?: number | null }>
): AdminStreakBucket[] {
  const counts = new Map(STREAK_BUCKETS.map((b) => [b.bucket, 0]))
  for (const user of users) {
    const streak = user.current_streak || 0
    const bucket = STREAK_BUCKETS.find((b) => streak >= b.min && streak <= b.max) || STREAK_BUCKETS[STREAK_BUCKETS.length - 1]
    counts.set(bucket.bucket, (counts.get(bucket.bucket) || 0) + 1)
  }
  return STREAK_BUCKETS.map((b) => ({ bucket: b.bucket, count: counts.get(b.bucket) || 0 }))
}

/**
 * Average module completion % across a learner's modules (0–100).
 *
 * `modules` is the output of `buildModuleProgress` (per-user). Returns 0 when
 * the learner has no module progress.
 */
export function computeModuleCompletionPct(modules: Array<{ completedPct: number }>): number {
  if (modules.length === 0) return 0
  const avg = modules.reduce((sum, m) => sum + m.completedPct, 0) / modules.length
  return clampPct(avg)
}

/** The level a learner sees, with its number because the top three share a title. */
export const LEVEL_LABELS: ReadonlyArray<{ level: number; label: string }> = LEVEL_THRESHOLDS.map(({ level, title }) => ({
  level,
  label: `Level ${level} (${title})`,
}))

/** People per level. `counts[0]` is level 1. */
export function buildLevelDistribution(counts: number[]): AdminLevelDistribution[] {
  const total = counts.reduce((sum, count) => sum + count, 0)
  return LEVEL_LABELS.map(({ level, label }, i) => ({
    level,
    label,
    count: counts[i] ?? 0,
    percentage: total > 0 ? Math.round(((counts[i] ?? 0) / total) * 1000) / 10 : 0,
  }))
}

/** Every `xp_events.source_type` the learner site writes with a positive amount. */
const XP_SOURCE_LABELS: Record<string, string> = {
  theory_read: 'Lessons read',
  quiz_correct: 'Quiz answers',
  quiz_bonus: 'Perfect quiz bonus',
  flashcard: 'Flashcards reviewed',
  reflection: 'Reflections',
  capstone: 'Capstones',
  streak: 'Daily streak',
  referral: 'Friends invited',
}
const OTHER_XP_SOURCE = 'other'

/** XP earned per source, largest first. A progress reset is a negative amount and is not a source. */
export function computeXpBySource(
  events: Array<{ xp_amount?: number | null; source_type?: string | null }>
): AdminXpSourceDistribution[] {
  const totals = new Map<string, number>()
  for (const event of events) {
    const amount = Math.max(0, event.xp_amount || 0)
    if (amount === 0) continue
    const source = event.source_type && event.source_type in XP_SOURCE_LABELS ? event.source_type : OTHER_XP_SOURCE
    totals.set(source, (totals.get(source) || 0) + amount)
  }

  const overallXp = [...totals.values()].reduce((sum, xp) => sum + xp, 0)
  return [...totals]
    .map(([source, xp]) => ({
      source,
      label: XP_SOURCE_LABELS[source] ?? 'Other',
      xp,
      percentage: Math.round((xp / overallXp) * 1000) / 10,
    }))
    .sort((a, b) => b.xp - a.xp)
}

/** Quiz score bands, highest first. A score belongs to the first band whose floor it reaches. */
const QUIZ_SCORE_BANDS = [
  { range: '90–100%', min: 90 },
  { range: '70–89%', min: 70 },
  { range: '50–69%', min: 50 },
  { range: '0–49%', min: 0 },
]

const oneDecimal = (value: number): number => Math.round(value * 10) / 10

/**
 * Quiz results from `quiz_attempts`, which has one row per answered question and no id that
 * groups the answers of one sitting. A "quiz" here is one learner's answers to one lesson's
 * questions in the range, so its score is that learner's share of correct answers.
 */
export function computeQuizPerformanceStats(
  answers: Array<{ user_id: string | null; lesson_id: string; is_correct: boolean | null }>
): AdminQuizPerformanceStats {
  const quizzes = new Map<string, { answered: number; correct: number }>()
  let correctAnswers = 0
  for (const { user_id, lesson_id, is_correct } of answers) {
    if (is_correct) correctAnswers++
    if (!user_id) continue
    const key = `${user_id}:${lesson_id}`
    const quiz = quizzes.get(key) ?? { answered: 0, correct: 0 }
    quizzes.set(key, { answered: quiz.answered + 1, correct: quiz.correct + (is_correct ? 1 : 0) })
  }

  const scores = [...quizzes.values()].map(({ answered, correct }) => (correct / answered) * 100)
  const bandOf = (score: number) => QUIZ_SCORE_BANDS.find((band) => score >= band.min)
  return {
    questionsAnswered: answers.length,
    correctAnswers,
    correctPct: answers.length > 0 ? oneDecimal((correctAnswers / answers.length) * 100) : null,
    quizzesTaken: scores.length,
    avgScorePct: scores.length > 0 ? oneDecimal(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
    scoreDistribution: QUIZ_SCORE_BANDS.map((band) => ({
      range: band.range,
      count: scores.filter((score) => bandOf(score) === band).length,
    })),
  }
}

/**
 * Computes sequential module drop-offs and completion rates across the curriculum.
 */
export function computeModuleDropOffs(
  modules: Array<{ slug: string; title: string; order: number; lessonIds: string[] }>,
  completedLessons: Array<{ lesson_id: string; user_id: string }>,
  totalPlatformLearners: number
): AdminModuleDropOff[] {

  if (modules.length === 0) return []

  // Build per-user completed lesson set
  const userCompletions = new Map<string, Set<string>>()
  for (const row of completedLessons) {
    if (!userCompletions.has(row.user_id)) userCompletions.set(row.user_id, new Set())
    userCompletions.get(row.user_id)!.add(row.lesson_id)
  }

  const sortedModules = [...modules].sort((a, b) => a.order - b.order)
  let prevCompleted = totalPlatformLearners

  return sortedModules.map((mod, idx) => {
    const lessonSet = new Set(mod.lessonIds)
    const lessonCount = lessonSet.size

    let startedCount = 0
    let completedCount = 0

    for (const [, userLessonSet] of userCompletions.entries()) {
      let completedInModule = 0
      for (const lid of lessonSet) {
        if (userLessonSet.has(lid)) completedInModule++
      }
      if (completedInModule > 0) startedCount++
      if (lessonCount > 0 && completedInModule >= lessonCount) completedCount++
    }

    const completionPct = startedCount > 0 ? Math.round((completedCount / startedCount) * 1000) / 10 : 0
    // Drop-off percentage from previous stage or started
    const dropOffBaseline = idx === 0 ? Math.max(startedCount, 1) : Math.max(prevCompleted, 1)
    const dropOffPct = Math.max(0, Math.round(((dropOffBaseline - startedCount) / dropOffBaseline) * 1000) / 10)
    prevCompleted = completedCount

    return {
      slug: mod.slug,
      title: mod.title,
      order: mod.order,
      lessonCount,
      learnersStarted: startedCount,
      learnersCompleted: completedCount,
      completionPct,
      dropOffPct,
    }
  })
}

/**
 * Builds daily XP velocity time-series.
 */
export function buildDailyXpSeries(
  events: Array<{ xp_amount?: number | null; created_at: string | Date }>,
  range: AdminDateRange
): AdminDailyXpPoint[] {
  const days: Date[] = eachDay(range)
  const totals = new Map<string, number>()
  for (const day of days) totals.set(toDateKey(day, range.timeZone), 0)

  for (const event of events) {
    if (!event.created_at) continue
    const amt = Math.max(0, event.xp_amount || 0)
    const key = toDateKey(new Date(event.created_at), range.timeZone)
    if (totals.has(key)) totals.set(key, (totals.get(key) || 0) + amt)
  }

  return days.map((day) => {
    const key = toDateKey(day, range.timeZone)
    return {
      date: key,
      label: key.slice(5),
      xp: totals.get(key) || 0,
      ...inProgressFlag(key, range),
    }
  })
}

/**
 * Builds daily certificate issuance time-series.
 */
export function buildCertificateSeries(
  certificates: Array<{ issued_at: string | Date }>,
  range: AdminDateRange
): AdminDailyCertificatePoint[] {
  const days: Date[] = eachDay(range)
  const totals = new Map<string, number>()
  for (const day of days) totals.set(toDateKey(day, range.timeZone), 0)

  for (const cert of certificates) {
    if (!cert.issued_at) continue
    const key = toDateKey(new Date(cert.issued_at), range.timeZone)
    if (totals.has(key)) totals.set(key, (totals.get(key) || 0) + 1)
  }

  return days.map((day) => {
    const key = toDateKey(day, range.timeZone)
    return {
      date: key,
      label: key.slice(5),
      count: totals.get(key) || 0,
      ...inProgressFlag(key, range),
    }
  })
}