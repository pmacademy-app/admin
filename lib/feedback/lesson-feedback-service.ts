import { fetchAllRows, type PageResult } from '@/lib/db/pagination'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'

export const ALLOWED_FEEDBACK_TAGS = [
  'great_breakdown',
  'clear_and_actionable',
  'too_technical',
  'confusing_example',
  'outdated',
  'pacing_too_fast',
  // Phase 7 (7.4) — length dimension. The widget measured clarity but had no way to report that a
  // lesson was *too long*, the exact churn signal this whole plan is trying to detect after the
  // Phase 4 recut. `too_long` is an issue tag (it flags the lesson for review like other issues).
  'too_long',
  // Phase 7 (7.4) — one-question churn survey. Mutually-exclusive answers to "would the length make
  // you stop?". Deliberately NOT issue tags: they measure churn intent, not lesson quality, so they
  // never pollute the clarity/needs-review metric. Stored in the same `tags` array — additive, no
  // schema migration, existing rows stay valid.
  'length_would_churn',
  'length_would_not_churn',
] as const

export type FeedbackTag = (typeof ALLOWED_FEEDBACK_TAGS)[number]

export const ISSUE_TAGS = new Set<FeedbackTag>([
  'too_technical',
  'confusing_example',
  'outdated',
  'pacing_too_fast',
  'too_long',
])

/** Phase 7 (7.4) — the churn-survey answers, kept out of the clarity/issue metric. */
export const CHURN_TAGS = new Set<FeedbackTag>(['length_would_churn', 'length_would_not_churn'])

export interface LessonFeedbackInput {
  rating: number // 1 to 5
  tags?: string[]
  comment?: string | null
}

export interface LessonFeedbackRecord {
  id: string
  userId: string
  lessonId: string
  rating: number
  tags: string[]
  comment: string | null
  createdAt: string
}

export interface LessonQualityMetrics {
  lessonId: string
  averageClarityScore: number | null // 1.0 to 5.0
  clarityPct: number | null // 0 to 100% (% ratings >= 4)
  totalFeedback: number
  flaggedIssuesCount: number
  needsReview: boolean
}

// Untyped helper chain for Supabase queries with dynamic schema fields
interface DBChain {
  [method: string]: (...args: unknown[]) => DBChain & Promise<{ data: unknown; error: unknown }>
}

/**
 * Records or updates a learner's feedback for a specific lesson.
 * Enforces:
 * - 1 submission per user per lesson per 24 hours (updates existing within window)
 * - Integer rating between 1 and 5
 * - Whitelisted clarity tags
 * - Sanitized comment (max 500 characters)
 */
export async function recordLessonFeedback(
  supabase: SupabaseClient<Database>,
  userId: string,
  lessonId: string,
  input: LessonFeedbackInput
): Promise<{ success: boolean; feedback: LessonFeedbackRecord; isUpdate: boolean }> {
  if (!userId || typeof userId !== 'string') {
    throw new Error('Authenticated user ID is required.')
  }

  if (!lessonId || typeof lessonId !== 'string' || !lessonId.trim()) {
    throw new Error('Valid lesson ID is required.')
  }

  const cleanLessonId = lessonId.trim()
  const rawRating = Number(input.rating)

  if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
    throw new Error('Rating must be an integer between 1 and 5.')
  }

  // Sanitize tags against allowed whitelist
  const rawTags = Array.isArray(input.tags) ? input.tags : []
  const sanitizedTags: string[] = Array.from(
    new Set(
      rawTags
        .filter((t): t is FeedbackTag => typeof t === 'string' && ALLOWED_FEEDBACK_TAGS.includes(t as FeedbackTag))
    )
  )

  // Sanitize comment
  const cleanComment = typeof input.comment === 'string' && input.comment.trim()
    ? input.comment.trim().slice(0, 500)
    : null

  // 1. Check for existing feedback within the last 24 hours to prevent duplicate ballot-stuffing
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const { data: recentExisting, error: lookupError } = (await (supabase
    .from('user_feedback') as unknown as DBChain)
    .select('id, rating, tags, content, created_at')
    .eq('user_id', userId)
    .eq('lesson_id', cleanLessonId)
    .eq('type', 'lesson_rating')
    .gte('created_at', twentyFourHoursAgo)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()) as unknown as {
      data: { id: string; rating: number; tags: string[]; content: string; created_at: string } | null
      error: unknown
    }

  // Without this answer a second rating would be stored next to the first.
  if (lookupError) {
    console.error('[lesson-feedback-service] Error reading existing feedback:', lookupError)
    throw new Error('Failed to record lesson feedback.')
  }

  if (recentExisting) {
    // Update the existing submission within the 24-hour window
    const { error: updateError } = await (supabase
      .from('user_feedback') as unknown as DBChain)
      .update({
        rating: rawRating,
        tags: sanitizedTags,
        content: cleanComment || '',
      })
      .eq('id', recentExisting.id)
      .eq('user_id', userId)

    if (updateError) {
      console.error('[lesson-feedback-service] Error updating existing feedback:', updateError)
      throw new Error('Failed to update lesson feedback.')
    }

    return {
      success: true,
      isUpdate: true,
      feedback: {
        id: recentExisting.id,
        userId,
        lessonId: cleanLessonId,
        rating: rawRating,
        tags: sanitizedTags,
        comment: cleanComment,
        createdAt: recentExisting.created_at,
      },
    }
  }

  // 2. Insert new feedback record
  const { data: newRecord, error: insertError } = (await (supabase
    .from('user_feedback') as unknown as DBChain)
    .insert({
      user_id: userId,
      lesson_id: cleanLessonId,
      type: 'lesson_rating',
      category: 'curriculum',
      source_event: 'lesson_feedback',
      rating: rawRating,
      tags: sanitizedTags,
      content: cleanComment || '',
      status: 'new',
    })
    .select('id, created_at')
    .single()) as unknown as {
      data: { id: string; created_at: string } | null
      error: unknown
    }

  if (insertError || !newRecord) {
    console.error('[lesson-feedback-service] Error inserting feedback:', insertError)
    throw new Error('Failed to record lesson feedback.')
  }

  return {
    success: true,
    isUpdate: false,
    feedback: {
      id: newRecord.id,
      userId,
      lessonId: cleanLessonId,
      rating: rawRating,
      tags: sanitizedTags,
      comment: cleanComment,
      createdAt: newRecord.created_at,
    },
  }
}

/**
 * Retrieves the learner's most recent feedback for a lesson (if any). Throws when it cannot be
 * read: that is not the same as "never rated".
 */
export async function getLearnerLessonFeedback(
  supabase: SupabaseClient<Database>,
  userId: string,
  lessonId: string
): Promise<LessonFeedbackRecord | null> {
  if (!userId || !lessonId) return null

  const { data, error } = (await (supabase
    .from('user_feedback') as unknown as DBChain)
    .select('id, user_id, lesson_id, rating, tags, content, created_at')
    .eq('user_id', userId)
    .eq('lesson_id', lessonId.trim())
    .eq('type', 'lesson_rating')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()) as unknown as {
      data: {
        id: string
        user_id: string
        lesson_id: string
        rating: number | null
        tags: string[] | null
        content: string | null
        created_at: string
      } | null
      error: { message: string } | null
    }

  if (error) throw new Error(`Lesson feedback could not be read: ${error.message}`)
  if (!data || data.rating === null) return null

  return {
    id: data.id,
    userId: data.user_id,
    lessonId: data.lesson_id,
    rating: data.rating,
    tags: Array.isArray(data.tags) ? data.tags : [],
    comment: data.content && data.content.trim() ? data.content.trim() : null,
    createdAt: data.created_at,
  }
}

type RatingRow = { rating: number | null; tags: string[] | null }

/** The metrics of one lesson's ratings, or null when none of them has a valid rating. */
function summarizeRatings(lessonId: string, rows: RatingRow[]): LessonQualityMetrics | null {
  const validRatings = rows
    .map((r) => r.rating)
    .filter((r): r is number => typeof r === 'number' && r >= 1 && r <= 5)
  if (validRatings.length === 0) return null

  const sum = validRatings.reduce((acc, r) => acc + r, 0)
  const avg = Math.round((sum / validRatings.length) * 10) / 10 // 1 decimal place
  const helpfulCount = validRatings.filter((r) => r >= 4).length

  const flaggedCount = rows.filter((row) => {
    const isLowRating = typeof row.rating === 'number' && row.rating <= 2
    const hasIssueTag = Array.isArray(row.tags) && row.tags.some((t) => ISSUE_TAGS.has(t as FeedbackTag))
    return isLowRating || hasIssueTag
  }).length

  return {
    lessonId,
    averageClarityScore: avg,
    clarityPct: Math.round((helpfulCount / validRatings.length) * 100),
    totalFeedback: validRatings.length,
    flaggedIssuesCount: flaggedCount,
    // Master Plan criteria: clarity < 3.5 automatically flags for review
    needsReview: avg < 3.5,
  }
}

/**
 * Computes aggregated quality metrics for a single lesson. Throws when they cannot be read.
 */
export async function getLessonQualityMetrics(
  supabase: SupabaseClient<Database>,
  lessonId: string
): Promise<LessonQualityMetrics> {
  const rows = await fetchAllRows<RatingRow>((from, to) =>
    (supabase.from('user_feedback') as unknown as DBChain)
      .select('rating, tags')
      .eq('lesson_id', lessonId.trim())
      .eq('type', 'lesson_rating')
      .order('id')
      .range(from, to) as unknown as PromiseLike<PageResult<RatingRow>>
  )
  return (
    summarizeRatings(lessonId, rows) ?? {
      lessonId,
      averageClarityScore: null,
      clarityPct: null,
      totalFeedback: 0,
      flaggedIssuesCount: 0,
      needsReview: false,
    }
  )
}

/**
 * Fetches lesson quality metrics mapped by lesson_id for Admin Curriculum workspace: those of
 * `lessonIds` (one module's lessons at most, the list goes in the URL), or of every lesson.
 * Throws when they cannot be read.
 */
export async function getAllLessonsQualityMetrics(
  supabase: SupabaseClient<Database>,
  lessonIds?: string[]
): Promise<Map<string, LessonQualityMetrics>> {
  type LessonRatingRow = RatingRow & { lesson_id: string }
  const rows = await fetchAllRows<LessonRatingRow>((from, to) => {
    const ratings = (supabase.from('user_feedback') as unknown as DBChain)
      .select('lesson_id, rating, tags')
      .eq('type', 'lesson_rating')
    const wanted = lessonIds ? ratings.in('lesson_id', lessonIds) : ratings.not('lesson_id', 'is', null)
    return wanted.order('id').range(from, to) as unknown as PromiseLike<PageResult<LessonRatingRow>>
  })

  const byLesson = new Map<string, LessonRatingRow[]>()
  for (const row of rows) {
    const list = byLesson.get(row.lesson_id)
    if (list) list.push(row)
    else byLesson.set(row.lesson_id, [row])
  }

  const result = new Map<string, LessonQualityMetrics>()
  for (const [lessonId, lessonRows] of byLesson) {
    const metrics = summarizeRatings(lessonId, lessonRows)
    if (metrics) result.set(lessonId, metrics)
  }
  return result
}
