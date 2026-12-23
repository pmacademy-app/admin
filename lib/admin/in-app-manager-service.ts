/**
 * In-app notifications an admin sends.
 *
 * "Send now" writes one row per person to `in_app_notifications` from here, about ten at a
 * time. A scheduled one is sent by the learner site, which writes one person at a time and is
 * cut off after a while, so scheduling is limited to `SCHEDULE_LIMIT` people.
 */

import { RouteError } from '@/lib/api/with-route'
import { fetchAllRows } from '@/lib/db/pagination'
import { globalFeatureFlagService } from '@/lib/notifications/feature-flags/service'
import { createInAppNotification } from '@/lib/notifications/in-app/service'
import { getBatchUserNotificationPreferences } from '@/lib/notifications/preferences/defaults'
import type { UserNotificationPreferences } from '@/lib/notifications/preferences/types'
import type { NotificationPriorityLevel } from '@/lib/notifications/types'
import { createServiceRoleClient } from '@/lib/supabase'
import { actionPrefix, EARLIER_ROWS, isRepeat, nextActionKey } from './action-key'
import type { RecordAudit } from './comms-route'
import { readNumberedPage } from './numbered-page'
import { buildIlikeOrFilter } from './search-filter'
import { assertUnchanged } from './seen-version'
import type { AdminUserFilters } from './types'
import { chunkIds, queryUserIds } from './user-filter-query'

/* ─── Types ──────────────────────────────────────────────────────────────── */

export type InAppBroadcastStatus =
  | 'draft'
  | 'scheduled'
  | 'sending'
  | 'completed'
  | 'paused'
  | 'cancelled'
  | 'failed'

export type InAppAudienceType = 'all' | 'individual' | 'cohort' | 'filtered'
export type InAppPriorityLevel = 'low' | 'medium' | 'high' | 'urgent'
export type InAppCategory =
  | 'announcement'
  | 'learning'
  | 'achievements'
  | 'product_updates'
  | 'security'
  | 'marketing'

export interface InAppBroadcastItem {
  id: string
  title: string
  body: string
  category: string
  priority: InAppPriorityLevel
  priorityNumber: number
  actionUrl: string | null
  audience: InAppAudienceType
  targetUserId: string | null
  targetCohortId: string | null
  recipientFilters: AdminUserFilters
  status: InAppBroadcastStatus
  scheduledAt: string | null
  sentAt: string | null
  expiresAt: string | null
  totalTargeted: number
  totalDelivered: number
  totalRead: number
  readRate: number
  createdBy: string | null
  idempotencyKey: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateInAppBroadcastInput {
  title: string
  body: string
  category?: InAppCategory | string
  priority?: InAppPriorityLevel
  actionUrl?: string | null
  audience?: InAppAudienceType
  targetUserId?: string | null
  targetCohortId?: string | null
  recipientFilters?: AdminUserFilters
  scheduledAt?: string | null
  expiresAt?: string | null
  /** `sending` checks the audience first. The row is saved as a draft; sending it is a separate call. */
  status?: 'draft' | 'scheduled' | 'sending'
  /** The number of people the admin saw. Needed for `sending`. */
  expectedCount?: number
  createdBy?: string | null
  idempotencyKey?: string | null
}

export interface UpdateInAppBroadcastInput {
  title?: string
  body?: string
  category?: InAppCategory | string
  priority?: InAppPriorityLevel
  actionUrl?: string | null
  audience?: InAppAudienceType
  targetUserId?: string | null
  targetCohortId?: string | null
  recipientFilters?: AdminUserFilters
  scheduledAt?: string | null
  expiresAt?: string | null
  /** The number of people the admin saw. Checked when a time is set; the edit form does not send it. */
  expectedCount?: number
  /** `updatedAt` of the notification the admin saw. Refused when it changed since. */
  expectedUpdatedAt?: string
}

export interface InAppBroadcastListResult {
  broadcasts: InAppBroadcastItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  metrics: {
    totalCreated: number
    totalDelivered: number
    totalRead: number
    averageReadRate: number
    scheduledCount: number
    draftCount: number
  }
}

export type InAppTarget = Pick<InAppBroadcastItem, 'audience' | 'targetUserId' | 'targetCohortId' | 'recipientFilters'>

export interface ExecuteInAppResult {
  success: true
  status: InAppBroadcastStatus
  isComplete: boolean
  targeted: number
  /** Everyone who has the notification now, earlier runs included. */
  delivered: number
  /** People left out because they turned these notifications off. */
  skipped: number
  /** Could not be written because of an error. The next run tries them again. */
  failed: number
  /** People nobody has tried yet. */
  remaining: number
  /** What to tell the admin. */
  notice: string
}

/* ─── Helpers ────────────────────────────────────────────────────────────── */

export function mapPriorityLevelToNumber(level: InAppPriorityLevel): number {
  switch (level) {
    case 'urgent':
      return 1
    case 'high':
      return 2
    case 'medium':
      return 5
    case 'low':
      return 8
    default:
      return 5
  }
}

export function mapNumberToPriorityLevel(num: number): InAppPriorityLevel {
  if (num <= 1) return 'urgent'
  if (num <= 2) return 'high'
  if (num <= 5) return 'medium'
  return 'low'
}

function mapPriorityToMatrixKey(level: InAppPriorityLevel): NotificationPriorityLevel {
  switch (level) {
    case 'urgent':
      return 'critical'
    case 'high':
      return 'high'
    case 'medium':
      return 'medium'
    case 'low':
      return 'low'
    default:
      return 'medium'
  }
}

function mapRowToItem(r: Record<string, unknown>): InAppBroadcastItem {
  const priorityNum = Number(r.priority) || 5
  const delivered = Number(r.total_delivered) || 0
  const read = Number(r.total_read) || 0
  const rate = delivered > 0 ? Math.round((read / delivered) * 100) : 0

  return {
    id: String(r.id),
    title: String(r.title || ''),
    body: String(r.body || ''),
    category: String(r.category || 'announcement'),
    priority: mapNumberToPriorityLevel(priorityNum),
    priorityNumber: priorityNum,
    actionUrl: r.action_url ? String(r.action_url) : null,
    audience: (r.audience as InAppAudienceType) || 'all',
    targetUserId: r.target_user_id ? String(r.target_user_id) : null,
    targetCohortId: r.target_cohort_id ? String(r.target_cohort_id) : null,
    recipientFilters: (r.recipient_filters as AdminUserFilters) || {},
    status: (r.status as InAppBroadcastStatus) || 'draft',
    scheduledAt: r.scheduled_at ? String(r.scheduled_at) : null,
    sentAt: r.sent_at ? String(r.sent_at) : null,
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    totalTargeted: Number(r.total_targeted) || 0,
    totalDelivered: delivered,
    totalRead: read,
    readRate: rate,
    createdBy: r.created_by ? String(r.created_by) : null,
    idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  }
}

/* ─── Rules ──────────────────────────────────────────────────────────────── */

/** The learner site writes scheduled notifications one by one and stops at its time limit. */
export const SCHEDULE_LIMIT = 200
const STALE_AFTER_MS = 48 * 60 * 60 * 1000
const PARALLEL_WRITES = 10
/** How many people are written before checking for a cancel. */
const CHECK_EVERY = 50
/** Leaves room to save progress before the route's 60 second limit. */
const RUN_BUDGET_MS = 40_000

const WAITING_STATUSES: readonly InAppBroadcastStatus[] = ['draft', 'scheduled', 'paused']

const now = () => new Date().toISOString()

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

const notFound = () => new RouteError(404, 'NOT_FOUND', 'This notification no longer exists. Refresh the list.')

const wrongStatus = (status: string, message: string) => new RouteError(409, 'INVALID_STATUS', message, { status })

/** The start of the key each learner's copy is stored under. */
const inboxKey = (broadcastId: string, userId = '') => `inapp-${broadcastId}-${userId}`

/** The broadcast a learner's copy belongs to. The key is `inapp-<36 character id>-<user id>`. */
const broadcastIdOf = (key: string) => key.slice('inapp-'.length, 'inapp-'.length + 36)

function assertFuture(scheduledAt: string): void {
  if (!(Date.parse(scheduledAt) > Date.now())) {
    throw new RouteError(400, 'VALIDATION', 'Pick a date and time in the future.')
  }
}

function assertNotEmpty(currentCount: number): void {
  if (currentCount > 0) return
  throw new RouteError(409, 'AUDIENCE_EMPTY', 'Nobody matches this audience. Change it and try again.', { currentCount })
}

/** One named person needs no count; any other audience can grow after the admin saw it. */
function assertConfirmed(target: InAppTarget, currentCount: number, expectedCount?: number): void {
  assertNotEmpty(currentCount)
  if (target.audience === 'individual') return
  if (expectedCount !== undefined && currentCount <= expectedCount) return
  throw new RouteError(
    409,
    'AUDIENCE_CHANGED',
    `This notification would go to ${people(currentCount)}. Check the number and confirm it to continue.`,
    { currentCount, ...(expectedCount === undefined ? {} : { expectedCount }) }
  )
}

/** Checks that the learner site can send this at a set time, and that nobody joined since the admin looked. */
async function assertSchedulable(target: InAppTarget, expectedCount?: number): Promise<void> {
  const currentCount = (await InAppManagerService.resolveRecipients(target)).length
  assertNotEmpty(currentCount)
  if (currentCount <= SCHEDULE_LIMIT) {
    if (expectedCount !== undefined) assertConfirmed(target, currentCount, expectedCount)
    return
  }
  throw new RouteError(
    409,
    'AUDIENCE_TOO_LARGE',
    `A scheduled notification can go to at most ${SCHEDULE_LIMIT} people, and this one would go to ${currentCount}. Send it now instead, or choose a smaller audience.`,
    { currentCount, limit: SCHEDULE_LIMIT }
  )
}

/** True when an edit changes what people read or who gets it. A new time alone does not count. */
function isDifferentMessage(existing: InAppBroadcastItem, input: UpdateInAppBroadcastInput): boolean {
  const fields = [
    'title',
    'body',
    'category',
    'priority',
    'actionUrl',
    'expiresAt',
    'audience',
    'targetUserId',
    'targetCohortId',
    'recipientFilters',
  ] as const
  const comparable = (value: unknown) => JSON.stringify(typeof value === 'string' ? value.trim() || null : (value ?? null))
  return fields.some((field) => input[field] !== undefined && comparable(input[field]) !== comparable(existing[field]))
}

function assertNotStale(broadcast: InAppBroadcastItem, isConfirmed?: boolean): void {
  if (isConfirmed || !['sending', 'paused', 'failed'].includes(broadcast.status)) return
  if (Date.now() - Date.parse(broadcast.updatedAt) < STALE_AFTER_MS) return
  throw new RouteError(
    409,
    'STALE_BROADCAST',
    'This notification has been waiting for more than 48 hours. Confirm that you still want to send it.',
    { startedAt: broadcast.updatedAt }
  )
}

/* ─── Reads and writes ───────────────────────────────────────────────────── */

async function loadBroadcast(id: string): Promise<InAppBroadcastItem | null> {
  const { data, error } = await createServiceRoleClient().from('in_app_broadcasts').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`The notification could not be read: ${error.message}`)
  return data && mapRowToItem(data as unknown as Record<string, unknown>)
}

async function requireBroadcast(id: string): Promise<InAppBroadcastItem> {
  const broadcast = await loadBroadcast(id)
  if (!broadcast) throw notFound()
  return broadcast
}

/** Changes a broadcast only while it has one of these statuses. False when it did not. */
const CHANGED_SINCE_SEEN = 'This notification changed after you opened it. Refresh, check it, then try again.'

async function updateWhile(
  id: string,
  statuses: readonly InAppBroadcastStatus[],
  patch: Record<string, unknown>,
  /** Also refuse when anything about it changed since it was read. */
  readAt?: string
): Promise<boolean> {
  let query = createServiceRoleClient()
    .from('in_app_broadcasts')
    .update({ ...patch, updated_at: now() } as never, { count: 'exact' })
    .eq('id', id)
    .in('status', [...statuses])
  if (readAt) query = query.eq('updated_at', readAt)
  const { count, error } = await query
  if (error) throw new Error(`The notification could not be saved: ${error.message}`)
  return Boolean(count)
}

async function loadPeopleWithCopy(broadcastId: string): Promise<Set<string>> {
  const rows = await fetchAllRows<{ user_id: string }>((from, to) =>
    createServiceRoleClient()
      .from('in_app_notifications')
      .select('user_id')
      .like('idempotency_key', `${inboxKey(broadcastId)}%`)
      .order('id')
      .range(from, to)
  )
  return new Set(rows.map((row) => row.user_id))
}

/** A person can have one copy, so a write that lost to another run's write is refused. */
async function hasCopy(broadcastId: string, userId: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from('in_app_notifications')
    .select('id')
    .eq('user_id', userId)
    .eq('idempotency_key', inboxKey(broadcastId, userId))
    .maybeSingle()
  return !error && data !== null
}

/** The newest rows with the same content, whoever made them. */
async function loadSameContent(prefix: string): Promise<InAppBroadcastItem[]> {
  const { data, error } = await createServiceRoleClient()
    .from('in_app_broadcasts')
    .select('*')
    .like('idempotency_key', `${prefix}%`)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(EARLIER_ROWS)
  if (error) throw new Error(`The notification could not be saved: ${error.message}`)
  return data.map((row) => mapRowToItem(row as unknown as Record<string, unknown>))
}

interface SendCounts {
  delivered: number
  read: number
}

/**
 * Deliveries and reads per broadcast. Reads are counted from the learners' own rows; the stored
 * number only wins when it is higher, which happens once old rows have expired.
 */
async function loadCounts(
  rows: Array<{ id: string; total_delivered: number; total_read: number }>
): Promise<Map<string, SendCounts>> {
  const readRows = await fetchAllRows<{ idempotency_key: string | null }>((from, to) =>
    createServiceRoleClient()
      .from('in_app_notifications')
      .select('idempotency_key')
      .like('idempotency_key', 'inapp-%')
      .eq('is_read', true)
      .order('id')
      .range(from, to)
  )
  const reads = new Map<string, number>()
  for (const { idempotency_key } of readRows) {
    const id = broadcastIdOf(idempotency_key ?? '')
    reads.set(id, (reads.get(id) ?? 0) + 1)
  }
  return new Map(
    rows.map((row) => {
      const read = Math.max(row.total_read, reads.get(row.id) ?? 0)
      return [row.id, { read, delivered: Math.max(row.total_delivered, read) }]
    })
  )
}

/** Keeps the read counts after the learners' rows expire. The list is still right if this fails. */
async function storeReadCounts(
  rows: Array<{ id: string; total_read: number }>,
  counts: Map<string, SendCounts>
): Promise<void> {
  const changed = rows.filter((row) => counts.get(row.id)!.read > row.total_read)
  const results = await Promise.all(
    changed.map((row) =>
      createServiceRoleClient().from('in_app_broadcasts').update({ total_read: counts.get(row.id)!.read }).eq('id', row.id)
    )
  )
  const failed = results.find((result) => result.error)
  if (failed) console.error('[InAppManagerService] Read counts were not stored:', failed.error?.message)
}

const readRate = ({ delivered, read }: SendCounts) => (delivered > 0 ? Math.round((read / delivered) * 100) : 0)

/* ─── Sending ────────────────────────────────────────────────────────────── */

interface RunTally {
  delivered: number
  skipped: number
  failed: number
  remaining: number
}

async function writeForPerson(
  broadcast: InAppBroadcastItem,
  userId: string,
  preferences: UserNotificationPreferences | undefined
): Promise<'delivered' | 'skipped' | 'failed'> {
  const result = await createInAppNotification({
    userId,
    idempotencyKey: inboxKey(broadcast.id, userId),
    category: broadcast.category,
    title: broadcast.title,
    body: broadcast.body,
    actionUrl: broadcast.actionUrl || undefined,
    priority: mapPriorityToMatrixKey(broadcast.priority),
    preloadedPreferences: preferences,
  })
  if (result.success) return 'delivered'
  if (result.reason?.startsWith('user_disabled_')) return 'skipped'
  return (await hasCopy(broadcast.id, userId)) ? 'delivered' : 'failed'
}

/** Writes for the given people until everyone is done, time is up, or the broadcast is cancelled. */
async function writeAudience(broadcast: InAppBroadcastItem, userIds: string[], deadline: number): Promise<RunTally> {
  const tally: RunTally = { delivered: 0, skipped: 0, failed: 0, remaining: userIds.length }
  for (const ids of chunkIds(userIds, CHECK_EVERY)) {
    if (Date.now() > deadline || (await loadBroadcast(broadcast.id))?.status !== 'sending') return tally
    const preferences = await getBatchUserNotificationPreferences(createServiceRoleClient(), ids, { strict: true })
    for (const group of chunkIds(ids, PARALLEL_WRITES)) {
      const outcomes = await Promise.all(group.map((id) => writeForPerson(broadcast, id, preferences.get(id))))
      for (const outcome of outcomes) tally[outcome] += 1
      tally.remaining -= group.length
    }
  }
  return tally
}

function describeRun(status: InAppBroadcastStatus, delivered: number, tally: RunTally): string {
  if (status === 'cancelled') return `Cancelled while it was being sent. ${people(delivered)} already received it.`
  const parts = [`Delivered to ${people(delivered)}.`]
  if (tally.skipped > 0) parts.push(`${people(tally.skipped)} left out because they turned these notifications off.`)
  if (tally.failed > 0) parts.push(`${people(tally.failed)} did not get it because of an error. Send again to retry them.`)
  if (tally.remaining > 0) parts.push(`${people(tally.remaining)} still to go. Send again to continue.`)
  return parts.join(' ')
}

/* ─── Service ────────────────────────────────────────────────────────────── */

export class InAppManagerService {
  /** One page of notifications, newest first, with the totals of all of them. A page past the end gives the last page. */
  static async listBroadcasts(
    page = 1,
    pageSize = 25,
    status?: string,
    search?: string
  ): Promise<InAppBroadcastListResult> {
    const supabase = createServiceRoleClient()
    const build = () => {
      let q = supabase
        .from('in_app_broadcasts')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id')

      if (status && status !== 'all') q = q.eq('status', status)
      if (search && search.trim()) q = q.or(buildIlikeOrFilter(['title', 'body'], search))
      return q
    }
    const { rows, ...paging } = await readNumberedPage<Record<string, unknown>>(build, page, pageSize)

    const summaries = await fetchAllRows<{ id: string; status: string; total_delivered: number; total_read: number }>(
      (from, to) =>
        supabase.from('in_app_broadcasts').select('id, status, total_delivered, total_read').order('id').range(from, to)
    )
    const counts = await loadCounts(summaries)
    await storeReadCounts(summaries, counts)

    const totals = { delivered: 0, read: 0 }
    for (const { delivered, read } of counts.values()) {
      totals.delivered += delivered
      totals.read += read
    }
    return {
      broadcasts: rows.map((row) => {
        const item = mapRowToItem(row)
        const itemCounts = counts.get(item.id) ?? { delivered: item.totalDelivered, read: item.totalRead }
        return {
          ...item,
          totalDelivered: itemCounts.delivered,
          totalRead: itemCounts.read,
          readRate: readRate(itemCounts),
        }
      }),
      ...paging,
      metrics: {
        totalCreated: summaries.length,
        totalDelivered: totals.delivered,
        totalRead: totals.read,
        averageReadRate: readRate(totals),
        scheduledCount: summaries.filter((row) => row.status === 'scheduled').length,
        draftCount: summaries.filter((row) => row.status === 'draft').length,
      },
    }
  }

  static async getBroadcast(id: string): Promise<InAppBroadcastItem | null> {
    return loadBroadcast(id)
  }

  /**
   * Saves a draft or a scheduled notification. The same content within ten minutes returns the
   * first row, whoever made it, so a double click or a retry cannot send twice.
   */
  static async createBroadcast(input: CreateInAppBroadcastInput): Promise<InAppBroadcastItem> {
    const { expectedCount, idempotencyKey, createdBy, ...content } = input
    const target: InAppTarget = {
      audience: input.audience || 'all',
      targetUserId: (input.audience === 'individual' && input.targetUserId) || null,
      targetCohortId: (input.audience === 'cohort' && input.targetCohortId) || null,
      recipientFilters: input.recipientFilters || {},
    }
    if (input.scheduledAt) {
      assertFuture(input.scheduledAt)
      await assertSchedulable(target, expectedCount)
    } else if (input.status === 'sending') {
      assertConfirmed(target, (await this.resolveRecipients(target)).length, expectedCount)
    }

    const row = {
      title: input.title.trim(),
      body: input.body.trim(),
      category: input.category || 'announcement',
      priority: mapPriorityLevelToNumber(input.priority || 'medium'),
      action_url: input.actionUrl?.trim() || null,
      audience: target.audience,
      target_user_id: target.targetUserId,
      target_cohort_id: target.targetCohortId,
      recipient_filters: target.recipientFilters,
      status: input.scheduledAt ? 'scheduled' : 'draft',
      scheduled_at: input.scheduledAt || null,
      expires_at: input.expiresAt || null,
      created_by: createdBy || null,
    }
    const prefix = actionPrefix('inapp-bcast', content)
    const earlier = idempotencyKey ? [] : await loadSameContent(prefix)
    const repeated = earlier.find((item) => isRepeat(item.createdAt) && item.status !== 'cancelled')
    if (repeated) return repeated

    const key = idempotencyKey || nextActionKey(prefix, earlier[0])
    const { data, error } = await createServiceRoleClient()
      .from('in_app_broadcasts')
      .insert({ ...row, idempotency_key: key } as never)
      .select()
      .single()
    if (error?.code === '23505') return this.requireByKey(key)
    if (error || !data) throw new Error(`The notification could not be saved: ${error?.message ?? 'no row returned'}`)
    return mapRowToItem(data as unknown as Record<string, unknown>)
  }

  private static async requireByKey(key: string): Promise<InAppBroadcastItem> {
    const { data, error } = await createServiceRoleClient()
      .from('in_app_broadcasts')
      .select('*')
      .eq('idempotency_key', key)
      .single()
    if (error) throw new Error(`The notification could not be saved: ${error.message}`)
    return mapRowToItem(data as unknown as Record<string, unknown>)
  }

  /**
   * Changes a notification. One that was already delivered also changes in the learners'
   * inboxes. Its audience and time can only change while it is waiting.
   */
  static async updateBroadcast(id: string, input: UpdateInAppBroadcastInput): Promise<InAppBroadcastItem> {
    const existing = await requireBroadcast(id)
    if (existing.status === 'cancelled') {
      throw wrongStatus(existing.status, 'A cancelled notification cannot be changed. Create a new one instead.')
    }
    assertUnchanged('updatedAt', existing.updatedAt, input.expectedUpdatedAt, CHANGED_SINCE_SEEN)
    const isWaiting = WAITING_STATUSES.includes(existing.status)

    const content: Record<string, unknown> = {}
    if (input.title !== undefined) content.title = input.title.trim()
    if (input.body !== undefined) content.body = input.body.trim()
    if (input.category !== undefined) content.category = input.category
    if (input.actionUrl !== undefined) content.action_url = input.actionUrl?.trim() || null
    if (input.priority !== undefined) content.priority = mapPriorityLevelToNumber(input.priority)

    const patch: Record<string, unknown> = { ...content }
    if (input.expiresAt !== undefined) patch.expires_at = input.expiresAt
    if (isWaiting) Object.assign(patch, await this.planWaitingChanges(existing, input))
    // The key is made from the first text. Left as it was, a new message with that text would get this one back.
    if (isDifferentMessage(existing, input)) patch.idempotency_key = `inapp-bcast-edited-${id}-${Date.now()}`

    const wasSaved = await updateWhile(id, [existing.status], patch, input.expectedUpdatedAt && existing.updatedAt)
    if (!wasSaved) throw wrongStatus(existing.status, 'This notification just changed. Refresh and try again.')

    if (!isWaiting && Object.keys(content).length > 0) {
      const { error } = await createServiceRoleClient()
        .from('in_app_notifications')
        .update(content as never)
        .like('idempotency_key', `${inboxKey(id)}%`)
      if (error) {
        console.error('[InAppManagerService] Inbox copies not updated:', { id, reason: error.message })
        throw new RouteError(
          503,
          'INBOX_NOT_UPDATED',
          'The notification is saved, but learners who already have it still see the old text. Save it again in a minute.'
        )
      }
    }
    return requireBroadcast(id)
  }

  /** Audience and time changes, checked against what the learner site can send. */
  private static async planWaitingChanges(
    existing: InAppBroadcastItem,
    input: UpdateInAppBroadcastInput
  ): Promise<Record<string, unknown>> {
    const target: InAppTarget = {
      audience: input.audience ?? existing.audience,
      targetUserId: input.targetUserId === undefined ? existing.targetUserId : input.targetUserId,
      targetCohortId: input.targetCohortId === undefined ? existing.targetCohortId : input.targetCohortId,
      recipientFilters: input.recipientFilters ?? existing.recipientFilters,
    }
    const patch: Record<string, unknown> = {
      audience: target.audience,
      target_user_id: target.targetUserId,
      target_cohort_id: target.targetCohortId,
      recipient_filters: target.recipientFilters,
    }
    if (input.scheduledAt === undefined) {
      if (existing.scheduledAt) await assertSchedulable(target)
      return patch
    }
    patch.scheduled_at = input.scheduledAt
    if (!input.scheduledAt) return { ...patch, status: 'draft' }

    // The edit form sends the stored time back without its seconds, so compare whole minutes.
    const minute = (value: string | null) => Math.floor(Date.parse(value ?? '') / 60_000)
    if (minute(input.scheduledAt) !== minute(existing.scheduledAt)) assertFuture(input.scheduledAt)
    await assertSchedulable(target, input.expectedCount)
    return existing.status === 'draft' ? { ...patch, status: 'scheduled' } : patch
  }

  /** Deletes one that is a draft, cancelled or failed. Copies learners already have stay. */
  static async deleteBroadcast(id: string, recordAudit?: RecordAudit): Promise<void> {
    const deletable: readonly InAppBroadcastStatus[] = ['draft', 'cancelled', 'failed']
    const refusal = 'Only a draft, cancelled or failed notification can be deleted. Cancel this one first.'
    const existing = await requireBroadcast(id)
    if (!deletable.includes(existing.status)) throw wrongStatus(existing.status, refusal)
    await recordAudit?.({ title: existing.title })

    const { count, error } = await createServiceRoleClient()
      .from('in_app_broadcasts')
      .delete({ count: 'exact' })
      .eq('id', id)
      .in('status', [...deletable])
    if (error) throw new Error(`The notification could not be deleted: ${error.message}`)
    if (!count) throw wrongStatus(existing.status, refusal)
  }

  /** Cancels anything that is not finished. A send that is running stops within a few seconds. */
  static async cancelBroadcast(id: string): Promise<void> {
    const wasCancelled = await updateWhile(id, [...WAITING_STATUSES, 'sending', 'failed', 'cancelled'], {
      status: 'cancelled',
      scheduled_at: null,
    })
    if (wasCancelled) return
    const { status } = await requireBroadcast(id)
    throw wrongStatus(status, 'This notification was already delivered, so there is nothing to cancel.')
  }

  static async pauseBroadcast(id: string): Promise<void> {
    if (await updateWhile(id, ['scheduled', 'paused'], { status: 'paused' })) return
    const { status } = await requireBroadcast(id)
    throw wrongStatus(status, 'Only a scheduled notification can be paused.')
  }

  static async resumeBroadcast(id: string): Promise<void> {
    const existing = await requireBroadcast(id)
    if (existing.status !== 'paused') throw wrongStatus(existing.status, 'Only a paused notification can be resumed.')
    if (!existing.scheduledAt || Date.parse(existing.scheduledAt) <= Date.now()) {
      throw new RouteError(
        409,
        'SCHEDULE_PASSED',
        'The scheduled time has passed. Edit the notification and pick a new time, or send it now.',
        { scheduledAt: existing.scheduledAt }
      )
    }
    await assertSchedulable(existing)
    if (!(await updateWhile(id, ['paused'], { status: 'scheduled' }))) {
      throw wrongStatus(existing.status, 'This notification just changed. Refresh and try again.')
    }
  }

  /** The people a notification goes to. Throws when they cannot be read. */
  static async resolveRecipients(target: InAppTarget): Promise<string[]> {
    if (target.audience === 'individual') {
      if (!target.targetUserId) return []
      const { data, error } = await createServiceRoleClient()
        .from('users')
        .select('id')
        .eq('id', target.targetUserId)
        .maybeSingle()
      if (error) throw new Error(`The account could not be read: ${error.message}`)
      return data ? [data.id] : []
    }

    if (target.audience === 'cohort') {
      const cohortId = target.targetCohortId
      if (!cohortId) return []
      const members = await fetchAllRows<{ user_id: string }>((from, to) =>
        createServiceRoleClient()
          .from('cohort_members')
          .select('user_id')
          .eq('cohort_id', cohortId)
          .order('user_id')
          .range(from, to)
      )
      return members.map((member) => member.user_id)
    }

    const { userIds } = await queryUserIds(target.audience === 'filtered' ? target.recipientFilters : {})
    return userIds
  }

  /**
   * Sends a notification to everyone who does not have it yet. Safe to run again after a
   * timeout or an error: the database allows one copy per person.
   */
  static async executeBroadcast(
    id: string,
    options: {
      expectedCount?: number
      confirmStale?: boolean
      /** `updatedAt` of the notification the admin saw. */
      expectedUpdatedAt?: string
      recordAudit?: RecordAudit
    } = {}
  ): Promise<ExecuteInAppResult> {
    const deadline = Date.now() + RUN_BUDGET_MS
    const broadcast = await requireBroadcast(id)
    if (broadcast.status === 'completed' || broadcast.status === 'cancelled') {
      throw wrongStatus(broadcast.status, 'This notification is already over. Create a new one to send again.')
    }
    assertUnchanged(
      'updatedAt',
      broadcast.updatedAt,
      options.expectedUpdatedAt,
      CHANGED_SINCE_SEEN
    )
    assertNotStale(broadcast, options.confirmStale)
    if (!(await globalFeatureFlagService.isEnabledAsync('IN_APP_NOTIFICATIONS_ENABLED'))) {
      throw new RouteError(409, 'IN_APP_SWITCHED_OFF', 'In-app notifications are switched off. Turn them on in Settings under Feature flags, then try again.')
    }
    const recipientIds = await this.resolveRecipients(broadcast)
    const targeted = recipientIds.length
    assertConfirmed(broadcast, targeted, options.expectedCount)
    await options.recordAudit?.({ recipientCount: targeted, previousStatus: broadcast.status })

    const claim = { status: 'sending', total_targeted: targeted }
    const isMine = await updateWhile(id, [broadcast.status], claim, broadcast.updatedAt)
    if (!isMine) throw wrongStatus(broadcast.status, 'This notification just changed. Refresh to see where it is.')

    const alreadyDelivered = await loadPeopleWithCopy(id)
    let tally = await writeAudience(broadcast, recipientIds.filter((userId) => !alreadyDelivered.has(userId)), deadline)
    let delivered = alreadyDelivered.size + tally.delivered

    const isDone = tally.failed === 0 && tally.remaining === 0
    const wasSaved = await updateWhile(id, ['sending'], {
      status: isDone ? 'completed' : 'sending',
      sent_at: isDone ? now() : null,
      total_delivered: delivered,
    })
    let status: InAppBroadcastStatus = isDone ? 'completed' : 'sending'
    if (!wasSaved) {
      // Cancelled, or finished by someone who sent it at the same time.
      status = (await loadBroadcast(id))?.status ?? 'cancelled'
      delivered = (await loadPeopleWithCopy(id)).size
      if (status === 'cancelled') await updateWhile(id, ['cancelled'], { total_delivered: delivered })
      if (status === 'completed') tally = { ...tally, failed: 0, remaining: 0 }
    }
    const notice = describeRun(status, delivered, tally)

    if (status !== 'cancelled' && tally.delivered === 0 && tally.failed > 0) {
      throw new RouteError(503, 'SEND_FAILED', notice, { delivered, failed: tally.failed, remaining: tally.remaining })
    }
    return {
      success: true,
      status,
      isComplete: status === 'completed',
      targeted,
      delivered,
      skipped: tally.skipped,
      failed: tally.failed,
      remaining: tally.remaining,
      notice,
    }
  }
}
