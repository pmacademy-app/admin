/**
 * Puts failed emails back in the queue. The learner site sends them with its next run.
 *
 * Every row is claimed by its status inside the update, so an email that moved on in the
 * meantime (sent, picked up, retried by someone else) is never sent a second time.
 */
import { RouteError } from '@/lib/api/with-route'
import { PRIORITY_MATRIX } from '@/lib/notifications/constants'
import { getBatchUserNotificationPreferences, isChannelEnabledByPreferences } from '@/lib/notifications/preferences/defaults'
import { AUTH_EMAIL_EXPIRED_RETRY_MESSAGE, isExpiredAuthQueueRow } from '@/lib/notifications/queue/helpers'
import type { NotificationCategory } from '@/lib/notifications/types'
import { createServiceRoleClient } from '@/lib/supabase'
import { CAMPAIGN_TEMPLATE } from './campaign'
import { statusOf } from './broadcast-state'
import type { RecordAudit } from './comms-route'
import { pluralize } from './format'
import { ATTENTION_WINDOW_DAYS, FAILED_EMAIL_STATUSES } from './ops-signals'
import { chunkIds } from './user-filter-query'

/** The most emails one "retry all" puts back. The answer says how many are left. */
const RETRY_ALL_LIMIT = 200
/** A row still marked as being sent after this long was abandoned by its run. */
const STALE_PROCESSING_MS = 15 * 60_000
const DAY_MS = 86_400_000
const NEXT_RUN = 'The learner site sends them with its next run, usually within 5 minutes.'
const COLUMNS =
  'id, user_id, to_email, template_key, template_variables, event_type, priority, status, skipped_reason, processing_at, broadcast_id'

export type FailedStatus = (typeof FAILED_EMAIL_STATUSES)[number]

interface QueueItem {
  id: string
  user_id: string
  to_email: string
  template_key: string
  template_variables: unknown
  event_type: string
  priority: number
  status: string
  skipped_reason: string | null
  processing_at: string | null
  broadcast_id: string | null
}

export interface RetryResult {
  retried: number
  /** The address unsubscribed or bounced. These rows are marked as suppressed. */
  suppressed: number
  /** The person turned these emails off. These rows are marked as skipped. */
  optedOut: number
  /** Sign-in emails whose link no longer works. */
  expired: number
  /** They belong to a broadcast that was cancelled. */
  cancelled: number
  /** Their status changed while this ran. */
  changed: number
}

export interface RetryAllResult extends RetryResult {
  matched: number
  /** Failed longer ago than the window, so they are left alone. */
  olderSkipped: number
  /** Failed inside the window, but over the limit of one run. */
  remaining: number
  message: string
}

const failure = (what: string, error: { message: string }) => new Error(`${what}: ${error.message}`)

/** These two always go out: without them a person cannot get into their account. */
const isSignInEmail = (templateKey: string) =>
  templateKey === 'auth.verify_email' || templateKey === 'auth.password_reset'

async function readSuppressed(items: QueueItem[]): Promise<Set<string>> {
  const emails = [...new Set(items.map((item) => item.to_email.trim().toLowerCase()))]
  const found = new Set<string>()
  for (const chunk of chunkIds(emails)) {
    const { data, error } = await createServiceRoleClient().from('email_suppressions').select('email').in('email', chunk)
    if (error) throw failure('The list of suppressed addresses could not be read', error)
    for (const row of data) found.add(row.email.toLowerCase())
  }
  return found
}

/** The switches an email obeys. They are the ones its sender checked when it was first queued. */
function categoriesOf({ template_key: key, event_type }: QueueItem): NotificationCategory[] {
  if (event_type === 'admin.broadcast') {
    return ['learning', 'product_updates', ...(key.startsWith('marketing.') && key !== CAMPAIGN_TEMPLATE ? (['marketing'] as const) : [])]
  }
  if (event_type === 'admin.manual_trigger') return ['learning']
  if (key.startsWith('auth.')) return ['security']
  if (key === 'achievement.certificate') return ['certificates']
  if (key === 'achievement.portfolio_published' || key.startsWith('nudge.')) return ['portfolio']
  return [key.startsWith('achievement.') ? 'achievements' : 'learning']
}

/** The emails whose person turned them off, then or since. */
async function readOptedOut(items: QueueItem[]): Promise<Set<QueueItem>> {
  const optional = items.filter(
    (item) => !isSignInEmail(item.template_key) && item.priority !== PRIORITY_MATRIX.critical.numericValue
  )
  const found = new Set<QueueItem>()
  for (const chunk of chunkIds(optional)) {
    const userIds = chunk.map((item) => item.user_id)
    const preferences = await getBatchUserNotificationPreferences(createServiceRoleClient(), userIds, { strict: true })
    for (const item of chunk) {
      const theirs = preferences.get(item.user_id)
      const isOff = theirs && categoriesOf(item).some((category) => !isChannelEnabledByPreferences(theirs, category, 'email'))
      if (isOff || item.skipped_reason === 'opted_out') found.add(item)
    }
  }
  return found
}

async function readCancelledBroadcasts(items: QueueItem[]): Promise<Set<string>> {
  const ids = [...new Set(items.flatMap((item) => item.broadcast_id ?? []))]
  const found = new Set<string>()
  for (const chunk of chunkIds(ids)) {
    const { data, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .select('id, status, recipient_filters')
      .in('id', chunk)
    if (error) throw failure('The broadcasts could not be read', error)
    for (const row of data) if (statusOf(row) === 'cancelled') found.add(row.id)
  }
  return found
}

/** Updates the rows that still have one of `statuses`, and answers how many that were. */
async function updateClaimed(items: QueueItem[], statuses: string[], changes: Record<string, unknown>): Promise<number> {
  let updated = 0
  for (const ids of chunkIds(items.map((item) => item.id))) {
    let query = createServiceRoleClient()
      .from('email_queue')
      .update({ ...changes, updated_at: new Date().toISOString() }, { count: 'exact' })
      .in('id', ids)
      .in('status', statuses)
    if (statuses.includes('processing')) {
      query = query.lte('processing_at', new Date(Date.now() - STALE_PROCESSING_MS).toISOString())
    }
    const { count, error } = await query
    if (error) throw failure('The emails could not be put back in the queue', error)
    updated += count ?? 0
  }
  return updated
}

async function requeue(items: QueueItem[], statuses: string[], recordAudit: RecordAudit): Promise<RetryResult> {
  const [suppressedEmails, cancelledBroadcasts, turnedOff] = await Promise.all([
    readSuppressed(items),
    readCancelledBroadcasts(items),
    readOptedOut(items),
  ])

  const eligible: QueueItem[] = []
  const suppressed: QueueItem[] = []
  const optedOut: QueueItem[] = []
  let expired = 0
  let cancelled = 0
  for (const item of items) {
    if (isExpiredAuthQueueRow(item.template_key, item.template_variables)) expired++
    else if (item.broadcast_id && cancelledBroadcasts.has(item.broadcast_id)) cancelled++
    else if (!isSignInEmail(item.template_key) && suppressedEmails.has(item.to_email.trim().toLowerCase())) {
      suppressed.push(item)
    } else if (turnedOff.has(item)) optedOut.push(item)
    else eligible.push(item)
  }
  const counts = { suppressed: suppressed.length, optedOut: optedOut.length, expired, cancelled }
  if (eligible.length + suppressed.length + optedOut.length > 0) await recordAudit({ emails: eligible.length, ...counts })

  await updateClaimed(suppressed, statuses, { status: 'suppressed', skipped_reason: 'email_suppressed' })
  await updateClaimed(optedOut, statuses, { status: 'skipped', skipped_reason: 'opted_out' })
  const retried = await updateClaimed(eligible, statuses, {
    status: 'pending',
    attempt_count: 0,
    error_message: null,
    failed_at: null,
    skipped_reason: null,
    scheduled_at: new Date().toISOString(),
    // The learner site skips rows whose retry time is in the future or that are still being sent.
    next_retry_at: null,
    processing_at: null,
  })
  return { retried, ...counts, changed: eligible.length - retried }
}

/** One sentence for each group that was left out. */
function leftOut(result: RetryResult): string[] {
  const notes: string[] = []
  if (result.suppressed) notes.push(`${pluralize(result.suppressed, 'address', 'addresses')} blocked, unsubscribed or bounced, so nothing is sent there.`)
  if (result.optedOut) notes.push(`${pluralize(result.optedOut, 'person', 'people')} turned these emails off, so nothing is sent to them.`)
  if (result.expired) notes.push(`${pluralize(result.expired, 'sign-in email')} expired. Ask the learner to request a new one.`)
  if (result.cancelled) notes.push(`${pluralize(result.cancelled, 'email')} belonged to a cancelled broadcast.`)
  if (result.changed) notes.push(`${pluralize(result.changed, 'email')} changed status in the meantime.`)
  return notes
}

/** Says what happened, or refuses when nothing at all was put back. */
function describe(result: RetryResult, notes: string[], counts: Record<string, unknown>): string {
  if (result.retried === 0) {
    throw new RouteError(409, 'NOTHING_RETRIED', ['No email was put back in the queue.', ...notes].join(' '), {
      ...result,
      ...counts,
    })
  }
  const verb = result.retried === 1 ? 'is' : 'are'
  return [`${pluralize(result.retried, 'email')} ${verb} back in the queue. ${NEXT_RUN}`, ...notes].join(' ')
}

/** Every email that failed in the last week, newest first. */
export async function retryAllFailed(
  statuses: readonly FailedStatus[],
  limit: number | undefined,
  recordAudit: RecordAudit
): Promise<RetryAllResult> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - ATTENTION_WINDOW_DAYS * DAY_MS).toISOString()
  const [recent, everything] = await Promise.all([
    supabase
      .from('email_queue')
      .select(COLUMNS, { count: 'exact' })
      .in('status', [...statuses])
      .gte('failed_at', since)
      .order('failed_at', { ascending: false })
      .order('id')
      .limit(Math.min(limit ?? RETRY_ALL_LIMIT, RETRY_ALL_LIMIT)),
    supabase.from('email_queue').select('id', { count: 'exact', head: true }).in('status', [...statuses]),
  ])
  const error = recent.error ?? everything.error
  if (error) throw failure('The failed emails could not be read', error)

  const items = recent.data as unknown as QueueItem[]
  const inWindow = recent.count ?? items.length
  const olderSkipped = Math.max(0, (everything.count ?? inWindow) - inWindow)
  const remaining = inWindow - items.length
  const windowNotes: string[] = []
  if (remaining) windowNotes.push(`${pluralize(remaining, 'more failed email')} left. Run this again for the rest.`)
  if (olderSkipped) windowNotes.push(`${pluralize(olderSkipped, 'email')} failed more than ${ATTENTION_WINDOW_DAYS} days ago and stayed as they were.`)

  const counts = { matched: items.length, olderSkipped, remaining }
  if (items.length === 0) {
    const message = [`No email failed in the last ${ATTENTION_WINDOW_DAYS} days.`, ...windowNotes].join(' ')
    throw new RouteError(409, 'NOTHING_RETRIED', message, { retried: 0, ...counts })
  }
  const result = await requeue(items, [...statuses], async (details) => recordAudit({ ...details, statuses, olderSkipped }))
  return { ...result, ...counts, message: describe(result, [...leftOut(result), ...windowNotes], counts) }
}

/** The failed emails among the ones the admin ticked. */
export async function retrySelected(
  ids: string[],
  recordAudit: RecordAudit
): Promise<RetryResult & { requested: number; notFailed: number; message: string }> {
  const { data, error } = await createServiceRoleClient()
    .from('email_queue')
    .select(COLUMNS)
    .in('id', ids)
    .in('status', [...FAILED_EMAIL_STATUSES])
  if (error) throw failure('The selected emails could not be read', error)

  const items = data as unknown as QueueItem[]
  const counts = { requested: ids.length, notFailed: ids.length - items.length }
  const notes = counts.notFailed ? [`${pluralize(counts.notFailed, 'selected email')} had not failed.`] : []
  const result = await requeue(items, [...FAILED_EMAIL_STATUSES], async (details) => recordAudit({ ...details, ...counts }))
  return { ...result, ...counts, message: describe(result, [...leftOut(result), ...notes], counts) }
}

const RETRYABLE_ONE = [...FAILED_EMAIL_STATUSES, 'retrying', 'skipped', 'suppressed']

/** One email. Unlike the lists, this also takes one that was skipped, or got stuck while sending. */
export async function retryOne(id: string, recordAudit: RecordAudit): Promise<{ message: string }> {
  const { data, error } = await createServiceRoleClient().from('email_queue').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw failure('The email could not be read', error)
  if (!data) throw new RouteError(404, 'NOT_FOUND', 'This email is no longer in the queue. Refresh the list.')

  const item = data as unknown as QueueItem
  const isStuck =
    item.status === 'processing' && Date.now() - new Date(item.processing_at ?? Date.now()).getTime() >= STALE_PROCESSING_MS
  if (!RETRYABLE_ONE.includes(item.status) && !isStuck) {
    const reason: Record<string, string> = {
      delivered: 'This email was already delivered.',
      processing: 'This email is being sent right now. Check again in a few minutes.',
      pending: 'This email is already waiting in the queue.',
    }
    throw new RouteError(409, 'INVALID_STATUS', reason[item.status] ?? 'This email cannot be sent again.', { status: item.status })
  }

  const result = await requeue([item], [item.status], async (details) =>
    recordAudit({ ...details, toEmail: item.to_email, templateKey: item.template_key, previousStatus: item.status })
  )
  if (result.expired) throw new RouteError(409, 'EXPIRED', AUTH_EMAIL_EXPIRED_RETRY_MESSAGE)
  if (result.suppressed) {
    throw new RouteError(409, 'RECIPIENT_SUPPRESSED', `Not sent: ${item.to_email} is blocked, or it unsubscribed or bounced.`)
  }
  if (result.optedOut) throw new RouteError(409, 'RECIPIENT_OPTED_OUT', 'Not sent: this person turned these emails off.')
  if (result.cancelled) throw new RouteError(409, 'BROADCAST_CANCELLED', 'Not sent: the broadcast it belongs to was cancelled.')
  if (result.changed) throw new RouteError(409, 'CONFLICT', 'The status of this email just changed. Refresh and look again.')
  return { message: `The email to ${item.to_email} is back in the queue. It goes out with the next run, usually within 5 minutes.` }
}
