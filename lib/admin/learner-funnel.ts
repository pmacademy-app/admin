import { TEST_CERTIFICATE_PREFIX } from '@/lib/certificates'
import { getLessonIdsForModule } from '@/lib/curriculum-registry'
import { createServiceRoleClient } from '@/lib/supabase'

import { cacheWithMaxAge } from './bounded-cache'
import { readCount } from './count-rows'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { CURRICULUM_MODULE_META } from './curriculum-meta'
import { buildFunnel, computeTrend } from './dashboard-aggregation'
import { fetchAllRowsInParallel } from './parallel-pages'
import { fetchRowsByPerson } from './rows-by-person'

import type { AdminDateRange, AdminFunnelStage } from './types'

/**
 * How far learners got, counted once for the dashboard and for analytics, so the two pages
 * cannot disagree. Every number is distinct people since launch. No RPC has these definitions:
 * `admin_funnel_distinct_users` counts drafts as submitted capstones and calls that a finished
 * module.
 */
export interface LearnerMilestones {
  signedUp: number
  /** One entry per person who completed a lesson: when they first did, or null when a completed lesson has no date. */
  firstLessonAt: Array<string | null>
  /** People who completed every lesson of at least one module (as in lib/academy/module-completion.ts). */
  finishedModule: number
  /** People who completed every lesson of every module. */
  finishedCourse: number
  /** People who handed in a capstone. A saved draft is not a submission. */
  submittedCapstone: number
  /** People with a full-course certificate. Test certificates are not counted. */
  earnedCertificate: number
}

const MILESTONES_CACHE_SECONDS = 90
const MODULE_LESSON_IDS = Object.keys(CURRICULUM_MODULE_META).map(getLessonIdsForModule)

type ServiceClient = ReturnType<typeof createServiceRoleClient>
type CompletedLesson = { user_id: string | null; lesson_id: string; completed_at: string | null }

const distinctPeople = (rows: Array<{ user_id: string | null }>): number =>
  new Set(rows.flatMap((row) => (row.user_id ? [row.user_id] : []))).size

/** The earlier of two dates. An unknown date counts as the earliest: the lesson was not done just now. */
const earlier = (a: string | null, b: string | null): string | null =>
  a === null || b === null ? null : Date.parse(a) <= Date.parse(b) ? a : b

function summarizeLessons(rows: CompletedLesson[]): Pick<LearnerMilestones, 'firstLessonAt' | 'finishedModule' | 'finishedCourse'> {
  const firstLessonAt = new Map<string, string | null>()
  const lessonsByPerson = new Map<string, Set<string>>()
  for (const { user_id, lesson_id, completed_at } of rows) {
    if (!user_id) continue
    const known = firstLessonAt.get(user_id)
    firstLessonAt.set(user_id, known === undefined ? completed_at : earlier(known, completed_at))
    lessonsByPerson.set(user_id, (lessonsByPerson.get(user_id) ?? new Set()).add(lesson_id))
  }

  let finishedModule = 0
  let finishedCourse = 0
  for (const done of lessonsByPerson.values()) {
    const finished = MODULE_LESSON_IDS.filter((ids) => ids.length > 0 && ids.every((id) => done.has(id))).length
    if (finished > 0) finishedModule += 1
    if (finished === MODULE_LESSON_IDS.length) finishedCourse += 1
  }
  return { firstLessonAt: [...firstLessonAt.values()], finishedModule, finishedCourse }
}

async function countSignUps(supabase: ServiceClient): Promise<number> {
  return readCount(await supabase.from('users').select('id', { count: 'exact', head: true }), 'sign-ups')
}

async function computeMilestones(): Promise<LearnerMilestones> {
  const supabase = createServiceRoleClient()
  const [signedUp, lessons, capstones, certificates] = await Promise.all([
    countSignUps(supabase),
    fetchRowsByPerson<Omit<CompletedLesson, 'user_id'>>(supabase, {
      table: 'user_lesson_progress',
      columns: ['lesson_id', 'completed_at'],
      where: (query, column) => query.eq(column('status'), 'completed'),
    }),
    fetchAllRowsInParallel<{ id: string; user_id: string | null }>(
      (from, to, options) =>
        supabase.from('capstone_submissions').select('id, user_id', options).neq('status', 'draft').order('id').range(from, to),
      (capstone) => capstone.id
    ),
    fetchAllRowsInParallel<{ id: string; user_id: string | null }>(
      (from, to, options) =>
        supabase
          .from('certificates')
          .select('id, user_id', options)
          .eq('type', 'full_curriculum')
          .not('certificate_code', 'like', `${TEST_CERTIFICATE_PREFIX}%`)
          .order('id')
          .range(from, to),
      (certificate) => certificate.id
    ),
  ])

  return {
    signedUp,
    ...summarizeLessons(lessons),
    submittedCapstone: distinctPeople(capstones),
    earnedCertificate: distinctPeople(certificates),
  }
}

/** Several sections of one page ask at the same moment; they share the read that is running. */
let running: Promise<LearnerMilestones> | null = null
function computeMilestonesOnce(): Promise<LearnerMilestones> {
  running ??= computeMilestones().finally(() => {
    running = null
  })
  return running
}

/** Cached for 90s. Throws when a read fails, so a failure is never cached or shown as zero. */
export const loadLearnerMilestones: () => Promise<LearnerMilestones> = cacheWithMaxAge(
  computeMilestonesOnce,
  ['admin-learner-milestones'],
  { revalidate: MILESTONES_CACHE_SECONDS, tags: [ADMIN_CACHE_TAGS.dashboard, ADMIN_CACHE_TAGS.analytics] }
)

/** The funnel both pages show. Each step is a share of everyone who signed up. */
export function buildLearnerFunnel(milestones: LearnerMilestones): AdminFunnelStage[] {
  return buildFunnel([
    { key: 'signed_up', label: 'Signed up', count: milestones.signedUp },
    { key: 'completed_lesson', label: 'Completed a lesson', count: milestones.firstLessonAt.length },
    { key: 'finished_module', label: 'Finished a module', count: milestones.finishedModule },
    { key: 'submitted_capstone', label: 'Submitted a capstone', count: milestones.submittedCapstone },
    { key: 'full_certificate', label: 'Earned the full certificate', count: milestones.earnedCertificate },
  ])
}

/** Everyone who has completed a lesson, and how much that grew during the range. */
export function startedLearnersIn(
  milestones: LearnerMilestones,
  range: Pick<AdminDateRange, 'start' | 'end'>
): { startedLearners: number; startedLearnersTrend: number | null } {
  const startedLearners = milestones.firstLessonAt.length
  const startedInRange = milestones.firstLessonAt.filter((at) => {
    if (at === null) return false
    const time = Date.parse(at)
    return time >= range.start.getTime() && time <= range.end.getTime()
  }).length
  return { startedLearners, startedLearnersTrend: computeTrend(startedLearners, startedLearners - startedInRange) }
}

/** Share of all sign-ups who completed every lesson of the course. */
export const courseCompletionPct = ({ finishedCourse, signedUp }: LearnerMilestones): number =>
  signedUp === 0 ? 0 : Math.round((finishedCourse / signedUp) * 1000) / 10
