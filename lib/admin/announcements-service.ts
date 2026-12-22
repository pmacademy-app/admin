/**
 * Announcements: banners inside the learner site.
 *
 * The learner site shows an announcement while its status is `active`, its `scheduled_at` is
 * empty or past, and its `expires_at` is empty or ahead. Nothing turns a `scheduled` one into
 * `active`, so an admin has to publish it.
 */
import { RouteError } from '@/lib/api/with-route'
import { createServiceRoleClient, type Tables, type TablesInsert, type TablesUpdate } from '@/lib/supabase'
import type { AnnouncementInput } from './announcement-schemas'
import type { RecordAudit } from './comms-route'
import { formatDateTime } from './format'
import { buildIlikeOrFilter } from './search-filter'

export type AnnouncementType = 'info' | 'warning' | 'critical' | 'success'
export type AnnouncementStatus = 'draft' | 'scheduled' | 'active' | 'paused' | 'expired'
export type AnnouncementTarget = 'all' | 'cohort' | 'individual'

export const SCHEDULED_NOTICE =
  'Scheduled announcements do not go live by themselves yet. Come back at that time and publish it.'

export interface SystemAnnouncementItem {
  id: string
  title: string
  content: string
  type: AnnouncementType
  status: AnnouncementStatus
  targetAudience: AnnouncementTarget
  targetCohortId: string | null
  targetUserId: string | null
  linkUrl: string | null
  linkText: string | null
  scheduledAt: string | null
  publishedAt: string | null
  expiresAt: string | null
  dismissible: boolean
  priority: number
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

type AnnouncementRow = Tables<'system_announcements'>

const toItem = (row: AnnouncementRow): SystemAnnouncementItem => ({
  id: row.id,
  title: row.title,
  content: row.content,
  type: row.type as AnnouncementType,
  status: row.status as AnnouncementStatus,
  targetAudience: row.target_audience as AnnouncementTarget,
  targetCohortId: row.target_cohort_id,
  targetUserId: row.target_user_id,
  linkUrl: row.link_url,
  linkText: row.link_text,
  scheduledAt: row.scheduled_at,
  publishedAt: row.published_at,
  expiresAt: row.expires_at,
  dismissible: row.dismissible,
  priority: row.priority,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const now = () => new Date().toISOString()
const isAhead = (date: string | null | undefined) => Boolean(date) && new Date(date!).getTime() > Date.now()
const isPast = (date: string | null | undefined) => Boolean(date) && !isAhead(date)
const failure = (what: string, error: { message: string } | null) => new Error(`${what}: ${error?.message ?? 'no row returned'}`)
const invalid = (message: string) => new RouteError(400, 'VALIDATION', message)
const notFound = () => new RouteError(404, 'NOT_FOUND', 'This announcement no longer exists. Refresh the list.')

/** Only the given fields, under their column names. */
function toColumns(input: AnnouncementInput): TablesUpdate<'system_announcements'> {
  const columns = {
    title: input.title,
    content: input.content,
    type: input.type,
    status: input.status,
    target_audience: input.targetAudience,
    target_cohort_id: input.targetCohortId,
    target_user_id: input.targetUserId,
    link_url: input.linkUrl,
    link_text: input.linkText,
    scheduled_at: input.scheduledAt,
    expires_at: input.expiresAt,
    dismissible: input.dismissible,
    priority: input.priority,
  }
  return Object.fromEntries(Object.entries(columns).filter(([, value]) => value !== undefined))
}

/**
 * Checks the announcement as it will be stored, and fills in what follows from its dates. A
 * date in the future always makes it a scheduled one: it must not show before then.
 */
function settle<T extends TablesUpdate<'system_announcements'>>(row: T): T {
  if (row.target_audience === 'cohort' && !row.target_cohort_id) throw invalid('Pick the cohort that should see it.')
  if (row.target_audience === 'individual' && !row.target_user_id) throw invalid('Pick the person who should see it.')
  if (isAhead(row.scheduled_at) && (row.status === 'draft' || row.status === 'active')) return { ...row, status: 'scheduled' }
  if (row.status === 'scheduled' && !row.scheduled_at) throw invalid('Pick a date and time.')
  if (row.status !== 'active') return row
  if (isPast(row.expires_at)) {
    throw invalid(`This announcement ended on ${formatDateTime(row.expires_at)}. Change the end date first.`)
  }
  return { ...row, published_at: row.published_at ?? now() }
}

async function readRow(id: string): Promise<AnnouncementRow> {
  const { data, error } = await createServiceRoleClient().from('system_announcements').select('*').eq('id', id).maybeSingle()
  if (error) throw failure('The announcement could not be read', error)
  if (!data) throw notFound()
  return data
}

async function updateRow(id: string, changes: TablesUpdate<'system_announcements'>): Promise<SystemAnnouncementItem> {
  const { data, error } = await createServiceRoleClient()
    .from('system_announcements')
    .update({ ...changes, updated_at: now() })
    .eq('id', id)
    .select('*')
    .maybeSingle()
  if (error) throw failure('The announcement could not be saved', error)
  if (!data) throw notFound()
  return toItem(data)
}

export class AnnouncementsService {
  /** Throws on a failed read, so the list is never empty because of an error. */
  public static async getAnnouncements(
    filters: { status?: string; search?: string; limit?: number; offset?: number } = {}
  ): Promise<{ announcements: SystemAnnouncementItem[]; totalCount: number }> {
    const { status, limit = 50, offset = 0 } = filters
    const search = filters.search?.trim()
    let query = createServiceRoleClient()
      .from('system_announcements')
      .select('*', { count: 'exact' })
      .order('priority', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id')
    if (status && status !== 'all') query = query.eq('status', status)
    if (search) query = query.or(buildIlikeOrFilter(['title'], search))

    const { data, error, count } = await query.range(offset, offset + limit - 1)
    if (error) throw failure('The announcements could not be read', error)
    return { announcements: data.map(toItem), totalCount: count ?? data.length }
  }

  public static async getAnnouncement(id: string): Promise<SystemAnnouncementItem> {
    return toItem(await readRow(id))
  }

  public static async createAnnouncement(
    input: AnnouncementInput & { title: string; content: string },
    createdBy: string
  ): Promise<SystemAnnouncementItem> {
    if (input.status === 'scheduled' && !isAhead(input.scheduledAt)) throw invalid('Pick a date and time in the future.')
    const row = settle<TablesInsert<'system_announcements'>>({
      ...toColumns(input),
      title: input.title,
      content: input.content,
      status: input.status ?? 'draft',
      created_by: createdBy,
    })
    const { data, error } = await createServiceRoleClient().from('system_announcements').insert(row).select('*').single()
    if (error || !data) throw failure('The announcement could not be saved', error)
    return toItem(data)
  }

  public static async updateAnnouncement(id: string, input: AnnouncementInput): Promise<SystemAnnouncementItem> {
    const current = await readRow(id)
    const { status, published_at } = settle({ ...current, ...toColumns(input) })
    return updateRow(id, { ...toColumns(input), status, published_at })
  }

  /** Shows it now. A planned date in the future is cleared, because it would keep it hidden. */
  public static async publishAnnouncement(id: string, recordAudit: RecordAudit): Promise<SystemAnnouncementItem> {
    const current = await readRow(id)
    const scheduled_at = isAhead(current.scheduled_at) ? null : current.scheduled_at
    settle({ ...current, status: 'active', scheduled_at })
    await recordAudit({ title: current.title, previousStatus: current.status })
    return updateRow(id, { status: 'active', scheduled_at, published_at: now() })
  }

  /** Hides it. Written without any check first, so it always works. */
  public static async pauseAnnouncement(id: string): Promise<SystemAnnouncementItem> {
    return updateRow(id, { status: 'paused' })
  }

  public static async deleteAnnouncement(id: string, recordAudit: RecordAudit): Promise<void> {
    const { title, status } = await readRow(id)
    await recordAudit({ title, status })
    const { error } = await createServiceRoleClient().from('system_announcements').delete().eq('id', id)
    if (error) throw failure('The announcement could not be deleted', error)
  }
}
