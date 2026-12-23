import { createServiceRoleClient } from '../supabase'
import { fetchAllRows } from '@/lib/db/pagination'
import { fetchCompiledLesson, fetchCurriculumData } from '../lesson-loader'
import { getAllCapstoneDefinitions } from '@/config/capstones'
import {
  buildCurriculumKpis,
  buildLessonOverviews,
  buildModuleCompletionStats,
  buildModuleOverviews,
  computeLessonCompletionPct,
  detectLessonTypes,
  getOrderedModuleSlugs,
} from './curriculum-aggregation'
import { cacheWithMaxAge } from './bounded-cache'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { CURRICULUM_MODULE_META, getCurriculumModuleMeta } from './curriculum-meta'
import { fetchRowsByPerson } from './rows-by-person'
import { computeQuizAvgScore } from './users-aggregation'
import {
  getAllLessonsQualityMetrics,
  getLessonQualityMetrics,
  type LessonQualityMetrics,
} from '@/lib/feedback/lesson-feedback-service'
import type {
  AdminCurriculumOverview,
  AdminLessonDetail,
  AdminModuleDetail,
} from './types'
import type { CompiledLesson, CurriculumEntry } from '@/types'

interface CompletedRow {
  lesson_id: string
  user_id: string
}

/** Every completed lesson, or only those of `lessonIds` (one module's lessons at most). Throws on failure. */
function fetchCompletedRows(
  supabase: ReturnType<typeof createServiceRoleClient>,
  lessonIds?: string[]
): Promise<CompletedRow[]> {
  return fetchRowsByPerson<{ lesson_id: string }>(supabase, {
    table: 'user_lesson_progress',
    columns: ['lesson_id'],
    where: (query, column) => {
      const completed = query.eq(column('status'), 'completed')
      return lessonIds ? completed.in(column('lesson_id'), lessonIds) : completed
    },
  })
}

/** For the pages that still have static content to show when a read fails. */
async function orFailed<T>(read: PromiseLike<T>, fallback: T, what: string): Promise<{ value: T; failed: boolean }> {
  try {
    return { value: await read, failed: false }
  } catch (err) {
    console.error(`[CurriculumService] ${what} could not be read:`, err)
    return { value: fallback, failed: true }
  }
}

/** The learners' own words on a lesson, newest first. Throws on failure. */
async function fetchRecentFeedback(
  supabase: ReturnType<typeof createServiceRoleClient>,
  lessonId: string
): Promise<NonNullable<AdminLessonDetail['recentFeedback']>> {
  const { data, error } = await supabase
    .from('user_feedback')
    .select('id, rating, tags, content, created_at')
    .eq('lesson_id', lessonId)
    .eq('type', 'lesson_rating')
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) throw new Error(error.message)
  return data.map((row) => ({
    id: row.id,
    rating: row.rating ?? 0,
    tags: row.tags ?? [],
    comment: row.content || null,
    createdAt: row.created_at,
  }))
}

const CURRICULUM_CACHE_SECONDS = 60

/**
 * Curriculum data service (Phase 4).
 *
 * Follows the same split as the dashboard: raw row fetching lives here, while
 * the bucketing/conversion math lives in the pure helpers under
 * `curriculum-aggregation.ts` so it can be unit-tested in isolation.
 *
 * Static content (curriculum.json + compiled lessons) is always available, so
 * only the live completion/engagement queries can fail. Those failures degrade
 * to zeroed stats with a `failed` flag rather than crashing the page — the
 * workspaces render an error state with a retry action (spec §63).
 */
export class CurriculumService {
  /** Loads every compiled lesson for a set of curriculum entries (deduped per render). */
  private static async fetchAllCompiledLessons(lessons: CurriculumEntry[]): Promise<CompiledLesson[]> {
    const results = await Promise.all(lessons.map((l) => fetchCompiledLesson(l.id)))
    return results.filter((l): l is CompiledLesson => l !== null)
  }

  private static async buildOverview(completedRows: CompletedRow[]): Promise<AdminCurriculumOverview> {
    const curriculum = await fetchCurriculumData()
    const lessons = curriculum?.lessons || []
    const compiledLessons = await this.fetchAllCompiledLessons(lessons)
    const stats = buildModuleCompletionStats(lessons, completedRows)

    return {
      kpis: buildCurriculumKpis({
        lessons,
        compiledLessons,
        capstoneCount: getAllCapstoneDefinitions().length,
      }),
      modules: buildModuleOverviews(lessons, stats, CURRICULUM_MODULE_META),
      totalLearners: new Set(completedRows.map((r) => r.user_id)).size,
      totalLessonsCompleted: completedRows.length,
    }
  }

  private static readonly loadOverview = cacheWithMaxAge(
    async () => CurriculumService.buildOverview(await fetchCompletedRows(createServiceRoleClient())),
    ['admin-curriculum-overview'],
    { revalidate: CURRICULUM_CACHE_SECONDS, tags: [ADMIN_CACHE_TAGS.curriculum] }
  )

  /**
   * Curriculum overview payload (spec §4.2): KPI cards + module cards.
   *
   * KPI counts (modules/lessons/quizzes/flashcards/capstones) come from static content and are
   * always accurate; completion stats are zero when the database is unreachable (`failed` lets
   * the workspace say so). A failure is not cached.
   */
  public static async getCurriculumOverview(): Promise<{ overview: AdminCurriculumOverview; failed: boolean }> {
    try {
      return { overview: await this.loadOverview(), failed: false }
    } catch (err) {
      console.error('[CurriculumService] completed lessons could not be read:', err)
      return { overview: await this.buildOverview([]), failed: true }
    }
  }

  /**
   * Module detail payload (spec §4.3–4.4): module header + lesson table.
   *
   * Returns `module: null` when the slug does not exist in the curriculum
   * (the page renders notFound). Completion stats degrade to zero on DB failure (`failed`).
   * `ratingsFailed` is separate: a missing rating then means "not known", not "no ratings".
   */
  public static async getModuleDetail(moduleSlug: string): Promise<{
    module: AdminModuleDetail | null
    failed: boolean
    ratingsFailed: boolean
  }> {
    const curriculum = await fetchCurriculumData()
    const lessons = curriculum?.lessons || []
    const moduleLessons = lessons
      .filter((l) => l.module === moduleSlug)
      .sort((a, b) => a.order - b.order)
    if (moduleLessons.length === 0) return { module: null, failed: false, ratingsFailed: false }

    const supabase = createServiceRoleClient()
    const lessonIds = moduleLessons.map((l) => l.id)
    const [compiledLessons, completed, ratings] = await Promise.all([
      this.fetchAllCompiledLessons(moduleLessons),
      orFailed(fetchCompletedRows(supabase, lessonIds), [], 'completed lessons'),
      orFailed(getAllLessonsQualityMetrics(supabase, lessonIds), new Map(), 'lesson ratings'),
    ])
    const { value: completedRows, failed } = completed

    const stats = buildModuleCompletionStats(moduleLessons, completedRows)
    const compiledMap = new Map(compiledLessons.map((l) => [l.id, l]))
    const lessonOverviews = buildLessonOverviews(moduleLessons, stats, compiledMap, ratings.value)
    const learnersStarted = stats.get(moduleSlug)?.learnersStarted || 0
    const avgCompletionPct =
      lessonOverviews.length > 0
        ? Math.round(
            (lessonOverviews.reduce((sum, l) => sum + l.completionPct, 0) / lessonOverviews.length) * 10
          ) / 10
        : 0
    const meta = getCurriculumModuleMeta(moduleSlug)
    const moduleNumber = getOrderedModuleSlugs(lessons).indexOf(moduleSlug) + 1

    return {
      module: {
        slug: moduleSlug,
        number: moduleNumber,
        name: meta?.name || moduleSlug,
        description: meta?.description || '',
        icon: meta?.icon || '📘',
        lessonCount: moduleLessons.length,
        learnersStarted,
        avgCompletionPct,
        status: 'published',
        lessons: lessonOverviews,
      },
      failed,
      ratingsFailed: ratings.failed,
    }
  }

  /**
   * Lesson detail payload (spec §4.5–4.6): metadata panel + learner preview.
   *
   * Returns `lesson: null` when the lesson id does not exist in the curriculum
   * (the page renders notFound). Completion/quiz stats degrade to zero on DB
   * failure: the preview itself is static content and always renders. `ratingsFailed` says that
   * the rating is not known, which is not the same as no ratings.
   */
  public static async getLessonDetail(lessonId: string): Promise<{
    lesson: AdminLessonDetail | null
    failed: boolean
    ratingsFailed: boolean
  }> {
    const [curriculum, compiled] = await Promise.all([fetchCurriculumData(), fetchCompiledLesson(lessonId)])
    const lessons = curriculum?.lessons || []
    const meta = lessons.find((l) => l.id === lessonId)
    if (!compiled || !meta) return { lesson: null, failed: false, ratingsFailed: false }

    const moduleLessons = lessons.filter((l) => l.module === meta.module)
    const supabase = createServiceRoleClient()

    const [completed, answers, ratings, feedback] = await Promise.all([
      orFailed(fetchCompletedRows(supabase, moduleLessons.map((l) => l.id)), [], 'completed lessons'),
      orFailed(
        fetchAllRows<{ is_correct: boolean }>((from, to) =>
          supabase.from('quiz_attempts').select('is_correct').eq('lesson_id', lessonId).order('id').range(from, to)
        ),
        [],
        'quiz answers'
      ),
      orFailed<LessonQualityMetrics | null>(getLessonQualityMetrics(supabase, lessonId), null, 'lesson ratings'),
      orFailed(fetchRecentFeedback(supabase, lessonId), [], 'lesson feedback'),
    ])
    const completedRows = completed.value

    const stats = buildModuleCompletionStats(moduleLessons, completedRows)
    const learnersStarted = stats.get(meta.module)?.learnersStarted || 0
    const completions = stats.get(meta.module)?.lessonCompletions.get(lessonId) || 0

    const moduleMeta = getCurriculumModuleMeta(meta.module)
    const moduleNumber = getOrderedModuleSlugs(lessons).indexOf(meta.module) + 1
    const globalOrder = lessons.findIndex((l) => l.id === lessonId) + 1
    const titleById = new Map(lessons.map((l) => [l.id, l.title]))
    const prerequisites = meta.prerequisites
      .map((id) => titleById.get(id))
      .filter((t): t is string => Boolean(t))

    return {
      lesson: {
        id: lessonId,
        slug: meta.slug,
        title: compiled.title || meta.title,
        module: meta.module,
        moduleName: moduleMeta?.name || meta.module,
        moduleNumber,
        order: meta.order,
        globalOrder,
        difficulty: meta.difficulty,
        estimatedReadingTime: meta.estimatedReadingTime,
        estimatedCompletionTime: meta.estimatedCompletionTime,
        prerequisites,
        types: detectLessonTypes(compiled.blocks),
        completions,
        completionPct: computeLessonCompletionPct(completions, learnersStarted),
        questionsAnswered: answers.value.length,
        quizAvgScore: computeQuizAvgScore(answers.value),
        status: 'published',
        blocks: compiled.blocks as Array<Record<string, unknown>>,
        clarityScore: ratings.value?.averageClarityScore ?? null,
        clarityPct: ratings.value?.clarityPct ?? null,
        feedbackCount: ratings.value?.totalFeedback,
        flaggedIssuesCount: ratings.value?.flaggedIssuesCount,
        needsReview: ratings.value?.needsReview,
        recentFeedback: feedback.value,
      },
      failed: completed.failed || answers.failed || ratings.failed || feedback.failed,
      ratingsFailed: ratings.failed,
    }
  }
}
