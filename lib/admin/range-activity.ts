import { TEST_CERTIFICATE_PREFIX } from '@/lib/certificates'
import { createServiceRoleClient } from '@/lib/supabase'

import {
  buildCertificateSeries,
  buildDailyXpSeries,
  computeNewVsReturning,
  computeQuizPerformanceStats,
  computeXpBySource,
} from './analytics-aggregation'
import { fetchActiveUsers } from './analytics-rpc'
import { cacheWithMaxAge } from './bounded-cache'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { buildLearnerSeries, buildLearningSeries, endOfDay, previousRange, toDateKey } from './dashboard-aggregation'
import { fetchAllRowsInParallel } from './parallel-pages'
import { fetchRowsByPerson } from './rows-by-person'

import type {
  AdminDailyCertificatePoint,
  AdminDailyXpPoint,
  AdminDateRange,
  AdminQuizPerformanceStats,
  AdminTimeSeriesPoint,
  AdminXpSourceDistribution,
} from './types'

/**
 * What happened in a date range, one loader per table. The dashboard cards, its charts and
 * analytics all take their numbers from here, so a table is read once per range and the pages
 * cannot disagree.
 *
 * Each loader is cached for 90s under the dashboard and analytics tags. Only totals are cached,
 * never rows. A loader throws when its table cannot be read, so a failure is never cached or
 * shown as zero.
 *
 * Call them outside other cached functions where possible: Next does not read a cache entry from
 * within another one, so a nested call always reads the table again.
 */

const ACTIVITY_CACHE_SECONDS = 90

/** A chart series with only the counts of its own table filled in. `mergeSeries` puts them together. */
type PartialSeries = AdminTimeSeriesPoint[]

const running = new Map<string, Promise<unknown>>()

/** Several sections of one page ask at the same moment; they share the read that is running. */
function shareRunning<T>(key: string, compute: () => Promise<T>): Promise<T> {
  const current = running.get(key) as Promise<T> | undefined
  if (current) return current
  const started = compute().finally(() => running.delete(key))
  running.set(key, started)
  return started
}

/**
 * The days are the key, because presets end at the current moment. A range that ends with today
 * so far is not the same as one that covers all of today: it is compared with other hours.
 */
function rangeKeyParts({ start, end, timeZone }: AdminDateRange): string[] {
  const wholeDays = end.getTime() === endOfDay(end, timeZone).getTime()
  return [toDateKey(start, timeZone), toDateKey(end, timeZone), wholeDays ? 'whole-days' : 'until-now']
}

function loadActivity<T>(table: string, range: AdminDateRange, compute: () => Promise<T>): Promise<T> {
  const keyParts = ['admin-range-activity', table, ...rangeKeyParts(range)]
  return cacheWithMaxAge(() => shareRunning(keyParts.join('|'), compute), keyParts, {
    revalidate: ACTIVITY_CACHE_SECONDS,
    tags: [ADMIN_CACHE_TAGS.dashboard, ADMIN_CACHE_TAGS.analytics],
  })()
}

/** From the start of the window a range is compared with to the end of the range. */
const comparedWindow = (range: AdminDateRange) => ({
  from: previousRange(range).start.toISOString(),
  to: range.end.toISOString(),
})

/** Separates the range from the window it is compared with. Rows between the two belong to neither. */
function splitByWindow<T>(rows: T[], range: AdminDateRange, dateOf: (row: T) => string): { current: T[]; previous: T[] } {
  const rowsIn = ({ start, end }: { start: Date; end: Date }) =>
    rows.filter((row) => {
      const time = Date.parse(dateOf(row))
      return time >= start.getTime() && time <= end.getTime()
    })
  return { current: rowsIn(range), previous: rowsIn(previousRange(range)) }
}

/* ─── XP ──────────────────────────────────────────────────────────────────── */

export interface XpActivity {
  /** People with XP in the range, and in the window it is compared with. */
  activeLearners: number
  activeLearnersPrevious: number
  xpEarned: number
  xpEarnedPrevious: number
  xpBySource: AdminXpSourceDistribution[]
  dailyXp: AdminDailyXpPoint[]
  /** Null when the database could not say who was active before the range. `series` then has no returning learners. */
  newVsReturning: { newLearners: number; returningLearners: number } | null
  series: PartialSeries
}

type XpRow = { user_id: string | null; xp_amount: number; source_type: string; created_at: string }

/** XP handed out. A progress reset is stored as a negative amount and is not "earned". */
const earnedXp = (rows: XpRow[]): number => rows.reduce((sum, row) => sum + Math.max(0, row.xp_amount || 0), 0)

/** The people behind a set of rows. A row whose person was removed belongs to nobody. */
const peopleIn = (rows: XpRow[]): Set<string> => new Set(rows.flatMap((row) => (row.user_id ? [row.user_id] : [])))

/** Carries a result that is usable but incomplete past the cache, which does not store what is thrown. */
class IncompleteXpActivity extends Error {
  constructor(readonly activity: XpActivity) {
    super('who was active before the range is unknown')
    this.name = 'IncompleteXpActivity'
  }
}

async function computeXpActivity(range: AdminDateRange): Promise<XpActivity> {
  const supabase = createServiceRoleClient()
  const { from, to } = comparedWindow(range)
  const [rows, activeUsers] = await Promise.all([
    fetchRowsByPerson<Omit<XpRow, 'user_id'>>(supabase, {
      table: 'xp_events',
      columns: ['xp_amount', 'source_type', 'created_at'],
      where: (query, column) => query.gte(column('created_at'), from).lte(column('created_at'), to),
    }),
    fetchActiveUsers(supabase, range.start.toISOString(), to),
  ])
  const { current, previous } = splitByWindow(rows, range, (row) => row.created_at)
  const people = peopleIn(current)
  const activeBefore = activeUsers?.activeBefore

  const activity: XpActivity = {
    activeLearners: people.size,
    activeLearnersPrevious: peopleIn(previous).size,
    xpEarned: earnedXp(current),
    xpEarnedPrevious: earnedXp(previous),
    xpBySource: computeXpBySource(current),
    dailyXp: buildDailyXpSeries(current, range),
    newVsReturning: activeBefore ? computeNewVsReturning({ activeUserIds: people, usersActiveBeforeWindow: activeBefore }) : null,
    series: buildLearnerSeries({
      range,
      newUsers: [],
      xpEvents: current.filter((row): row is typeof row & { user_id: string } => row.user_id !== null),
      usersActiveBeforeWindow: activeBefore ?? new Set(),
    }),
  }
  if (!activeBefore) throw new IncompleteXpActivity(activity)
  return activity
}

export async function loadXpActivity(range: AdminDateRange): Promise<XpActivity> {
  try {
    return await loadActivity('xp', range, () => computeXpActivity(range))
  } catch (err) {
    if (err instanceof IncompleteXpActivity) return err.activity
    throw err
  }
}

/* ─── Quiz answers ────────────────────────────────────────────────────────── */

export interface AnswerActivity {
  quizStats: AdminQuizPerformanceStats
  series: PartialSeries
}

async function computeAnswerActivity(range: AdminDateRange): Promise<AnswerActivity> {
  const answers = await fetchRowsByPerson<{ lesson_id: string; is_correct: boolean; attempted_at: string }>(createServiceRoleClient(), {
    table: 'quiz_attempts',
    columns: ['lesson_id', 'is_correct', 'attempted_at'],
    where: (query, column) =>
      query.gte(column('attempted_at'), range.start.toISOString()).lte(column('attempted_at'), range.end.toISOString()),
  })
  return {
    quizStats: computeQuizPerformanceStats(answers),
    series: buildLearningSeries({ range, lessonsCompleted: [], answers, capstonesSubmitted: [] }),
  }
}

export const loadAnswerActivity = (range: AdminDateRange): Promise<AnswerActivity> =>
  loadActivity('answers', range, () => computeAnswerActivity(range))

/* ─── Completed lessons ───────────────────────────────────────────────────── */

export interface LessonActivity {
  completed: number
  completedPrevious: number
  series: PartialSeries
}

async function computeLessonActivity(range: AdminDateRange): Promise<LessonActivity> {
  const { from, to } = comparedWindow(range)
  const lessons = await fetchRowsByPerson<{ completed_at: string }>(createServiceRoleClient(), {
    table: 'user_lesson_progress',
    columns: ['completed_at'],
    where: (query, column) =>
      query.eq(column('status'), 'completed').gte(column('completed_at'), from).lte(column('completed_at'), to),
  })
  const { current, previous } = splitByWindow(lessons, range, (lesson) => lesson.completed_at)
  return {
    completed: current.length,
    completedPrevious: previous.length,
    series: buildLearningSeries({ range, lessonsCompleted: current, answers: [], capstonesSubmitted: [] }),
  }
}

export const loadLessonActivity = (range: AdminDateRange): Promise<LessonActivity> =>
  loadActivity('lessons', range, () => computeLessonActivity(range))

/* ─── Sign-ups, capstones and certificates ────────────────────────────────── */

export interface SignUpActivity {
  newUsers: number
  newUsersPrevious: number
  series: PartialSeries
}

async function computeSignUpActivity(range: AdminDateRange): Promise<SignUpActivity> {
  const supabase = createServiceRoleClient()
  const { from, to } = comparedWindow(range)
  const users = await fetchAllRowsInParallel<{ id: string; created_at: string }>(
    (first, last, options) =>
      supabase
        .from('users')
        .select('id, created_at', options)
        .gte('created_at', from)
        .lte('created_at', to)
        .order('created_at')
        .order('id')
        .range(first, last),
    (user) => user.id
  )
  const { current, previous } = splitByWindow(users, range, (user) => user.created_at)
  return {
    newUsers: current.length,
    newUsersPrevious: previous.length,
    series: buildLearnerSeries({ range, newUsers: current, xpEvents: [], usersActiveBeforeWindow: new Set() }),
  }
}

export const loadSignUpActivity = (range: AdminDateRange): Promise<SignUpActivity> =>
  loadActivity('sign-ups', range, () => computeSignUpActivity(range))

export interface CapstoneActivity {
  submitted: number
  reviewed: number
  series: PartialSeries
}

async function computeCapstoneActivity(range: AdminDateRange): Promise<CapstoneActivity> {
  const supabase = createServiceRoleClient()
  const capstones = await fetchAllRowsInParallel<{ id: string; status: string; submitted_at: string }>(
    (first, last, options) =>
      supabase
        .from('capstone_submissions')
        .select('id, status, submitted_at', options)
        // Saving a draft also sets submitted_at.
        .neq('status', 'draft')
        .gte('submitted_at', range.start.toISOString())
        .lte('submitted_at', range.end.toISOString())
        .order('submitted_at')
        .order('id')
        .range(first, last),
    (capstone) => capstone.id
  )
  return {
    submitted: capstones.length,
    reviewed: capstones.filter((capstone) => capstone.status === 'reviewed').length,
    series: buildLearningSeries({ range, lessonsCompleted: [], answers: [], capstonesSubmitted: capstones }),
  }
}

export const loadCapstoneActivity = (range: AdminDateRange): Promise<CapstoneActivity> =>
  loadActivity('capstones', range, () => computeCapstoneActivity(range))

export interface CertificateActivity {
  issued: number
  issuedPrevious: number
  daily: AdminDailyCertificatePoint[]
}

async function computeCertificateActivity(range: AdminDateRange): Promise<CertificateActivity> {
  const supabase = createServiceRoleClient()
  const { from, to } = comparedWindow(range)
  const certificates = await fetchAllRowsInParallel<{ id: string; issued_at: string }>(
    (first, last, options) =>
      supabase
        .from('certificates')
        .select('id, issued_at', options)
        .not('certificate_code', 'like', `${TEST_CERTIFICATE_PREFIX}%`)
        .gte('issued_at', from)
        .lte('issued_at', to)
        .order('issued_at')
        .order('id')
        .range(first, last),
    (certificate) => certificate.id
  )
  const { current, previous } = splitByWindow(certificates, range, (certificate) => certificate.issued_at)
  return { issued: current.length, issuedPrevious: previous.length, daily: buildCertificateSeries(current, range) }
}

export const loadCertificateActivity = (range: AdminDateRange): Promise<CertificateActivity> =>
  loadActivity('certificates', range, () => computeCertificateActivity(range))
