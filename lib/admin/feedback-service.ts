import { unstable_cache, revalidateTag } from 'next/cache'
import { revalidateLearner } from '@/lib/learner-revalidate'
import { lessonIdFromSegment, lessonPath } from '@/lib/curriculum/lesson-url'
import { getCurriculumModuleMeta } from './curriculum-meta'
import { fetchCurriculumData } from '../lesson-loader'
import { createServiceRoleClient } from '../supabase'
import { updateInGroups, type BulkResult } from './bulk-status'
import { logAdminAction } from './guard'
import {
  normalizeModerationPaging,
  normalizeModerationStatus,
  runCountedPage,
  type ModerationPage,
  type ModerationPageParams,
  type RangeableCountQuery,
} from './moderation-service'

export interface TestimonialItem {
  id: string
  userId: string | null
  authorName: string
  /** The author could not be looked up, so `authorName` is a stand-in, not their name. */
  authorLookupFailed?: boolean
  authorRole: string
  sourceEvent: string
  content: string
  status: 'pending' | 'approved' | 'rejected'
  isPublished: boolean
  reviewedBy: string | null
  reviewedAt: string | null
  createdAt: string
}

interface TestimonialRow {
  id: string
  user_id: string | null
  source_event: string
  content: string
  status: string
  is_published: boolean
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}

/** Status tabs the testimonials view offers (FeedbackModerationView). */
export const TESTIMONIAL_STATUS_FILTERS = ['all', 'pending', 'approved', 'rejected'] as const
/** Statuses an admin can set on private feedback (FeedbackListView). */
export const FEEDBACK_STATUSES = ['new', 'reviewed', 'planned', 'resolved', 'dismissed'] as const
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]
export const PRIVATE_FEEDBACK_STATUS_FILTERS = ['all', ...FEEDBACK_STATUSES] as const

export const TESTIMONIAL_ACTIONS = ['approve', 'publish', 'unpublish', 'reject', 'edit'] as const
export type TestimonialAction = (typeof TESTIMONIAL_ACTIONS)[number]

/** What each action writes. Only `publish` puts a testimonial on the site. */
const TESTIMONIAL_CHANGES: Record<TestimonialAction, { status?: string; is_published?: boolean }> = {
  approve: { status: 'approved' },
  publish: { status: 'approved', is_published: true },
  unpublish: { is_published: false },
  reject: { status: 'rejected', is_published: false },
  edit: {},
}

export type TestimonialOutcome =
  | { status: 'ok'; testimonialStatus: string; isPublished: boolean; learnerCachePurged: boolean }
  | { status: 'not_found' }
  /** Someone else decided since the list was loaded. Nothing was changed. */
  | { status: 'conflict'; current: TestimonialState }
  | { status: 'failed' }

export interface TestimonialState {
  status: string
  isPublished: boolean
}

export type FeedbackStatusOutcome =
  | { status: 'ok' | 'not_found' | 'failed' }
  | { status: 'conflict'; current: { status: string } }

export interface AdminPrivateFeedbackItem {
  id: string
  userId: string | null
  authorName: string
  authorEmail: string | null
  /** False for a deleted account. Only says something when `authorLookupFailed` is false. */
  userExists: boolean
  /** The sender could not be looked up: name, email and whether the account exists are unknown. */
  authorLookupFailed?: boolean
  category: string
  sourceEvent: string
  content: string
  rating: number | null
  status: string
  createdAt: string
  lesson: FeedbackLessonRef | null
  tags: string[]
  /** The page it was sent from, when that is a page of the learner site. */
  pagePath: string | null
}

interface PrivateFeedbackRow {
  id: string
  user_id: string | null
  category: string
  source_event: string
  content: string
  rating: number | null
  status: string
  created_at: string
  lesson_id?: string | null
  tags?: string[] | null
  page_url?: string | null
}

type FeedbackUserRow = { id: string; name?: string | null; username?: string | null; email?: string | null }

const PRIVATE_FEEDBACK_COLUMNS =
  'id, user_id, category, source_event, content, rating, status, created_at, lesson_id, tags, page_url'

export interface FeedbackLessonRef {
  id: string
  /** Null for a lesson the curriculum does not have (any more). */
  title: string | null
  moduleName: string | null
  /** The lesson's path on the learner site. */
  path: string | null
}

/** `page_url` is what a browser sent: only a path on the learner site is used. */
const sitePath = (url: string | null | undefined): string | null =>
  url && /^\/(?![/\\])/.test(url) ? url : null

function lessonIdOfPath(path: string | null): string | null {
  const segment = path?.match(/^\/academy\/[^/?#]+\/([^/?#]+)\/?(?:[?#]|$)/)?.[1]
  if (!segment) return null
  try {
    return lessonIdFromSegment(segment)
  } catch {
    // A broken percent escape.
    return null
  }
}

/** The lesson of each row that is about one, with one read of the curriculum for the page. */
async function lessonRefs(rows: PrivateFeedbackRow[]): Promise<Array<FeedbackLessonRef | null>> {
  const ids = rows.map((row) => row.lesson_id || lessonIdOfPath(sitePath(row.page_url)))
  if (!ids.some(Boolean)) return ids.map(() => null)

  const lessons = new Map((await fetchCurriculumData())?.lessons.map((lesson) => [lesson.id, lesson]))
  return ids.map((id) => {
    if (!id) return null
    const lesson = lessons.get(id)
    return {
      id,
      title: lesson?.title ?? null,
      moduleName: lesson ? (getCurriculumModuleMeta(lesson.module)?.name ?? lesson.module) : null,
      path: lesson ? lessonPath(lesson.module, id) : null,
    }
  })
}

export class FeedbackAdminService {
  /**
   * Looks up author rows for a set of user ids in chunked `.in()` reads (no per-row queries).
   * Null when they could not be read, which is not the same as deleted.
   */
  private static async fetchAuthors(
    supabase: ReturnType<typeof createServiceRoleClient>,
    userIds: string[]
  ): Promise<FeedbackUserRow[] | null> {
    const uniqueIds = [...new Set(userIds)]
    const rows: FeedbackUserRow[] = []
    const CHUNK = 500
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const { data, error } = await supabase
        .from('users')
        .select('id, name, username, email')
        .in('id', uniqueIds.slice(i, i + CHUNK))
      if (error) {
        console.warn('[FeedbackAdminService] Authors could not be read:', error)
        return null
      }
      rows.push(...((data ?? []) as unknown as FeedbackUserRow[]))
    }
    return rows
  }

  /** Attributes testimonial rows to their authors (one batched users lookup). */
  private static async toTestimonialItems(
    supabase: ReturnType<typeof createServiceRoleClient>,
    rows: TestimonialRow[]
  ): Promise<TestimonialItem[]> {
    const userIds = rows.map((t) => t.user_id).filter(Boolean) as string[]
    const userMap = new Map<string, { name: string; username: string }>()
    let lookupFailed = false

    if (userIds.length > 0) {
      const uList = await this.fetchAuthors(supabase, userIds)
      lookupFailed = uList === null
      uList?.forEach((u) => {
        userMap.set(u.id, {
          name: u.name?.trim() || u.username?.trim() || (u.email ? u.email.split('@')[0] : '') || 'Learner',
          username: u.username?.trim() || `user_${u.id.substring(0, 6)}`,
        })
      })
    }

    return rows.map((item) => {
      const itemExt = item as unknown as TestimonialRow & { author_name?: string; author_role?: string }
      const userMeta = item.user_id ? userMap.get(item.user_id) : null
      const authorLookupFailed = lookupFailed && Boolean(item.user_id) && !itemExt.author_name
      return {
        id: item.id,
        userId: item.user_id,
        authorName: authorLookupFailed
          ? 'Learner'
          : itemExt.author_name || userMeta?.name || (item.user_id ? 'Deleted Learner' : 'Prodily Learner'),
        authorLookupFailed,
        authorRole: itemExt.author_role || 'Prodily Learner',
        sourceEvent: item.source_event,
        content: item.content,
        status: item.status as 'pending' | 'approved' | 'rejected',
        isPublished: item.is_published,
        reviewedBy: item.reviewed_by,
        reviewedAt: item.reviewed_at,
        createdAt: item.created_at,
      }
    })
  }

  /** Attributes private feedback rows to their authors (one batched users lookup). */
  private static async toPrivateFeedbackItems(
    supabase: ReturnType<typeof createServiceRoleClient>,
    rows: PrivateFeedbackRow[]
  ): Promise<AdminPrivateFeedbackItem[]> {
    const userIds = rows.map((f) => f.user_id).filter(Boolean) as string[]
    const userMap = new Map<string, { name: string; email: string }>()
    let lookupFailed = false

    if (userIds.length > 0) {
      const uList = await this.fetchAuthors(supabase, userIds)
      lookupFailed = uList === null
      uList?.forEach((u) => {
        userMap.set(u.id, {
          name: u.name?.trim() || u.username?.trim() || (u.email ? u.email.split('@')[0] : '') || 'Learner',
          email: u.email || '',
        })
      })
    }

    const lessons = await lessonRefs(rows)
    return rows.map((f, index) => {
      const userInfo = f.user_id ? userMap.get(f.user_id) : null
      const authorLookupFailed = lookupFailed && Boolean(f.user_id)
      const missingName = authorLookupFailed ? 'Learner' : f.user_id ? 'Deleted Learner' : 'Anonymous Learner'
      return {
        id: f.id,
        userId: f.user_id,
        authorName: userInfo ? userInfo.name : missingName,
        authorEmail: userInfo ? userInfo.email : null,
        // Unknown counts as existing, so nobody is called deleted and the link to them stays.
        userExists: Boolean(userInfo) || authorLookupFailed,
        authorLookupFailed,
        category: f.category,
        sourceEvent: f.source_event,
        content: f.content,
        rating: f.rating,
        status: f.status,
        createdAt: f.created_at,
        lesson: lessons[index],
        tags: f.tags ?? [],
        pagePath: sitePath(f.page_url),
      }
    })
  }

  /**
   * Submits learner feedback into testimonials queue (status: pending, is_published: false).
   */
  public static async submitFeedback(
    userId: string | null,
    content: string,
    sourceEvent: string = 'general'
  ): Promise<TestimonialItem | null> {
    const supabase = createServiceRoleClient()
    const cleanContent = content.trim()
    if (!cleanContent) throw new Error('Feedback content cannot be empty.')

    const { data, error } = await supabase
      .from('testimonials')
      .insert({
        user_id: userId,
        content: cleanContent,
        source_event: sourceEvent,
        status: 'pending',
        is_published: false,
      })
      .select('*')
      .single()

    if (error || !data) {
      console.error('[FeedbackAdminService] Error submitting feedback:', error)
      return null
    }

    const row = data as TestimonialRow

    return {
      id: row.id,
      userId: row.user_id,
      authorName: 'Learner',
      authorRole: 'Product Management Student',
      sourceEvent: row.source_event,
      content: row.content,
      status: row.status as 'pending' | 'approved' | 'rejected',
      isPublished: row.is_published,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      createdAt: row.created_at,
    }
  }

  /**
   * One page of the testimonials queue (admin R6 B7).
   *
   * Filter (FeedbackModerationView): `status` is 'all', 'pending', 'approved' or
   * 'rejected'; absent or unknown -> 'all', the view's default. Exact `status` match;
   * newest first. The view has no search, so none is offered here.
   */
  public static async getModerationQueuePage(
    params: ModerationPageParams = {}
  ): Promise<ModerationPage<TestimonialItem>> {
    const { page, pageSize, from, to } = normalizeModerationPaging(params.page, params.pageSize)
    const status = normalizeModerationStatus(params.status, TESTIMONIAL_STATUS_FILTERS, 'all')
    const supabase = createServiceRoleClient()

    const build = () => {
      let query = supabase.from('testimonials').select('*', { count: 'exact' })
      if (status !== 'all') query = query.eq('status', status)
      return query.order('created_at', { ascending: false }).order('id', { ascending: false })
    }

    try {
      const { rows, total } = await runCountedPage<TestimonialRow>(
        () => build() as unknown as RangeableCountQuery,
        from,
        to
      )
      return { items: await this.toTestimonialItems(supabase, rows), total, page, pageSize, failed: false }
    } catch (err) {
      console.warn('[FeedbackAdminService] getModerationQueuePage failed:', err)
      return { items: [], total: 0, page, pageSize, failed: true }
    }
  }

  /**
   * Applies one moderation action to a testimonial, and refreshes the learner site's copy.
   * `expected` is what the admin was looking at. When it is given, nothing changes unless the
   * testimonial is still like that.
   */
  public static async moderateTestimonial(
    adminUserId: string,
    adminEmail: string,
    testimonialId: string,
    action: TestimonialAction,
    updatedContent?: string,
    expected: Partial<TestimonialState> = {}
  ): Promise<TestimonialOutcome> {
    const supabase = createServiceRoleClient()
    const content = updatedContent?.trim()
    const change = {
      ...TESTIMONIAL_CHANGES[action],
      ...(content ? { content } : {}),
      reviewed_by: adminUserId,
      reviewed_at: new Date().toISOString(),
    }

    let update = supabase
      .from('testimonials')
      .update(change as import('@/lib/supabase').TablesUpdate<'testimonials'>)
      .eq('id', testimonialId)
    if (expected.status !== undefined) update = update.eq('status', expected.status)
    if (expected.isPublished !== undefined) update = update.eq('is_published', expected.isPublished)
    const { data, error } = await update.select('status, is_published')
    if (error) {
      console.error('[FeedbackAdminService] Error moderating testimonial:', error)
      return { status: 'failed' }
    }
    const saved = (data ?? [])[0] as { status: string; is_published: boolean } | undefined
    if (!saved) {
      const now = await supabase.from('testimonials').select('status, is_published').eq('id', testimonialId).maybeSingle()
      if (now.error) return { status: 'failed' }
      if (!now.data) return { status: 'not_found' }
      return { status: 'conflict', current: { status: now.data.status, isPublished: now.data.is_published } }
    }

    await logAdminAction(adminUserId, adminEmail, `testimonial_${action}`, 'testimonial', testimonialId, {
      action,
      updatedContent: Boolean(content),
    })

    try {
      (revalidateTag as unknown as (tag: string) => void)('testimonials')
    } catch {
      // Ignored outside request context
    }
    // The testimonials the marketing pages show are cached on the learner site (admin split).
    const purge = await revalidateLearner({ tags: [{ tag: 'testimonials' }] })
    return {
      status: 'ok',
      testimonialStatus: saved.status,
      isPublished: saved.is_published,
      learnerCachePurged: purge === 'sent',
    }
  }

  /**
   * Rejects many testimonials, which also takes them off the website. Rejecting is the only bulk
   * decision: publishing is made one at a time.
   */
  public static async rejectTestimonials(
    adminUserId: string,
    adminEmail: string,
    items: Array<{ id: string; expectedStatus: string; expectedIsPublished: boolean }>
  ): Promise<BulkResult & { learnerCacheStale: boolean }> {
    const supabase = createServiceRoleClient()
    const result = await updateInGroups(
      items,
      (item) => `${item.expectedStatus} ${item.expectedIsPublished}`,
      (ids, seen) =>
        supabase
          .from('testimonials')
          .update({ ...TESTIMONIAL_CHANGES.reject, reviewed_by: adminUserId, reviewed_at: new Date().toISOString() })
          .in('id', ids)
          .eq('status', seen.expectedStatus)
          .eq('is_published', seen.expectedIsPublished)
          .select('id')
    )
    if (result.changed.length === 0) return { ...result, learnerCacheStale: false }

    await logAdminAction(adminUserId, adminEmail, 'testimonial_reject', 'testimonial', undefined, {
      count: result.changed.length,
      ids: result.changed,
    })
    try {
      (revalidateTag as unknown as (tag: string) => void)('testimonials')
    } catch {
      // Ignored outside request context
    }
    const purge = await revalidateLearner({ tags: [{ tag: 'testimonials' }] })
    const tookDown = items.some((item) => item.expectedIsPublished && result.changed.includes(item.id))
    return { ...result, learnerCacheStale: tookDown && purge !== 'sent' }
  }

  /**
   * Fetches published testimonials for public Marketing site (GET /api/testimonials).
   */
  public static async getPublishedTestimonials(): Promise<Array<{ id: string; authorName: string; role: string; content: string; createdAt: string }>> {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return []
    }

    try {
      const fetcher = unstable_cache(
        async () => {
          try {
            const supabase = createServiceRoleClient()

            const { data, error } = await supabase
              .from('testimonials')
              .select('id, user_id, author_name, author_role, headline, rating, content, created_at')
              .eq('is_published', true)
              .eq('status', 'approved')
              .order('created_at', { ascending: false })

            if (error || !data) return []

            const rows = data as Array<{
              id: string
              user_id: string | null
              author_name?: string | null
              author_role?: string | null
              headline?: string | null
              rating?: number | null
              content: string
              created_at: string
            }>

            const userIds = rows.map((t) => t.user_id).filter(Boolean) as string[]
            const userMap = new Map<string, string>()

            if (userIds.length > 0) {
              const { data: usersData } = await supabase
                .from('users')
                .select('id, name, username, email')
                .in('id', userIds)

              if (usersData) {
                const uList = usersData as unknown as Array<{ id: string; name?: string | null; username?: string | null; email?: string | null }>
                uList.forEach((u) => {
                  userMap.set(u.id, u.name?.trim() || u.username?.trim() || (u.email ? u.email.split('@')[0] : '') || 'Learner')
                })
              }
            }

            return rows.map((t) => ({
              id: t.id,
              authorName: t.author_name || (t.user_id ? userMap.get(t.user_id) : null) || 'Prodily Learner',
              role: t.author_role || 'Prodily Learner',
              content: t.content,
              createdAt: t.created_at,
            }))
          } catch {
            return []
          }
        },
        ['published-testimonials-v1'],
        // Next takes the MINIMUM of this and the revalidate of any page that awaits
        // it, so a 60s cache here silently pinned /reviews to 60s no matter what that
        // page declared. Kept in step with the page (1800s): both consumers are
        // public marketing surfaces showing admin-published testimonials, which change
        // rarely. The `testimonials` tag is retained so on-demand invalidation stays
        // available if it is ever wired up.
        { revalidate: 1800, tags: ['testimonials'] }
      )

      return await fetcher()
    } catch {
      return []
    }
  }

  /**
   * One page of private product feedback (admin R6 B7).
   *
   * Filter: FeedbackListView has no filter today, so `status` defaults to 'all'; a known
   * status ('new', 'reviewed', 'planned', 'resolved', 'dismissed') is an exact match and
   * an unknown one falls back to 'all'. Newest first. No search, matching the view.
   */
  public static async getPrivateFeedbackPage(
    params: ModerationPageParams = {}
  ): Promise<ModerationPage<AdminPrivateFeedbackItem>> {
    const { page, pageSize, from, to } = normalizeModerationPaging(params.page, params.pageSize)
    const status = normalizeModerationStatus(params.status, PRIVATE_FEEDBACK_STATUS_FILTERS, 'all')
    const supabase = createServiceRoleClient()

    const build = () => {
      let query = supabase.from('user_feedback').select(PRIVATE_FEEDBACK_COLUMNS, { count: 'exact' })
      if (status !== 'all') query = query.eq('status', status)
      return query.order('created_at', { ascending: false }).order('id', { ascending: false })
    }

    try {
      const { rows, total } = await runCountedPage<PrivateFeedbackRow>(
        () => build() as unknown as RangeableCountQuery,
        from,
        to
      )
      return { items: await this.toPrivateFeedbackItems(supabase, rows), total, page, pageSize, failed: false }
    } catch (err) {
      console.warn('[FeedbackAdminService] getPrivateFeedbackPage failed:', err)
      return { items: [], total: 0, page, pageSize, failed: true }
    }
  }

  /**
   * Sets the status of one piece of private feedback and records it in the audit log. With
   * `expectedStatus`, only when that is still its status.
   */
  public static async updateFeedbackStatus(
    adminUserId: string,
    adminEmail: string,
    feedbackId: string,
    status: FeedbackStatus,
    expectedStatus?: string
  ): Promise<FeedbackStatusOutcome> {
    const supabase = createServiceRoleClient()
    const update = supabase.from('user_feedback').update({ status }).eq('id', feedbackId)
    const { data, error } = await (expectedStatus === undefined ? update : update.eq('status', expectedStatus)).select('id')
    if (error) {
      console.error('[FeedbackAdminService] Error updating feedback status:', error)
      return { status: 'failed' }
    }
    if ((data ?? []).length === 0) {
      const now = await supabase.from('user_feedback').select('status').eq('id', feedbackId).maybeSingle()
      if (now.error) return { status: 'failed' }
      return now.data ? { status: 'conflict', current: { status: now.data.status } } : { status: 'not_found' }
    }

    await logAdminAction(adminUserId, adminEmail, `feedback_status_${status}`, 'feedback', feedbackId, { status })
    return { status: 'ok' }
  }

  /** The bulk form of `updateFeedbackStatus`: each row only while it has the status the admin saw. */
  public static async updateFeedbackStatuses(
    adminUserId: string,
    adminEmail: string,
    status: FeedbackStatus,
    items: Array<{ id: string; expectedStatus: string }>
  ): Promise<BulkResult> {
    const supabase = createServiceRoleClient()
    const result = await updateInGroups(
      items,
      (item) => item.expectedStatus,
      (ids, seen) =>
        supabase.from('user_feedback').update({ status }).in('id', ids).eq('status', seen.expectedStatus).select('id')
    )
    if (result.changed.length > 0) {
      await logAdminAction(adminUserId, adminEmail, `feedback_status_${status}`, 'feedback', undefined, {
        count: result.changed.length,
        ids: result.changed,
      })
    }
    return result
  }
}
