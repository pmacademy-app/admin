/**
 * Email broadcasts.
 *
 * The audience is worked out once, when a broadcast is scheduled or first sent, and stored as
 * `{ userIds, sourceFilters }`. From then on the list of people cannot change: the admin
 * confirmed a number, and that is who gets the email. The learner site reads the same shape
 * when it sends a scheduled broadcast.
 *
 * This app puts the emails in the queue. The learner site sends them.
 */

import { createServiceRoleClient } from '@/lib/supabase'
import { RouteError } from '@/lib/api/with-route'
import { fetchAllRows } from '@/lib/db/pagination'
import { PRIORITY_MATRIX } from '@/lib/notifications/constants'
import { getBatchUserNotificationPreferences } from '@/lib/notifications/preferences/defaults'
import type { UserNotificationPreferences } from '@/lib/notifications/preferences/types'
import { enqueueNotificationItem, type EnqueueRefusal } from '@/lib/notifications/queue/processor'
import type { Json } from '@/types/database'
import type { RecordAudit } from './comms-route'
import { emailQueueNotice, runEmailQueue } from './cron-trigger'
import { FAILED_EMAIL_STATUSES } from './ops-signals'
import { assertBroadcastTemplate, assertNoSubjectOverride } from './template-gate'
import type { AdminUserFilters } from './types'
import {
  chunkIds,
  countMatchingUsers,
  queryUserIds,
  sampleMatchingUsers,
  type SampledUser,
  type UserFilterOptions,
} from './user-filter-query'

/* --- Types -------------------------------------------------------------- */

export type BroadcastStatus = 'draft' | 'scheduled' | 'sending' | 'paused' | 'completed' | 'failed' | 'cancelled'

export interface BroadcastRecord {
  id: string
  name: string
  description: string | null
  template_key: string
  subject_override: string | null
  batch_size: number
  status: BroadcastStatus
  /** The filters the admin chose, also after the audience was fixed. */
  recipient_filters: AdminUserFilters
  scheduled_at: string | null
  started_at: string | null
  completed_at: string | null
  /** Emails put in the queue. Delivery is reported by the queue. */
  sent_count: number
  failed_count: number
  /** People left out because they unsubscribed or opted out. */
  skipped_count: number
  total_recipients: number | null
  last_batch_index: number
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface CreateBroadcastInput {
  name: string
  description?: string
  template_key: string
  batch_size?: number
  recipient_filters?: AdminUserFilters
  created_by?: string
}

export interface UpdateBroadcastInput {
  name?: string
  description?: string
  template_key?: string
  /** Only an empty value is accepted: it clears a custom subject set before they were refused. */
  subject_override?: string
  batch_size?: number
  recipient_filters?: AdminUserFilters
}

export interface BroadcastListResult {
  broadcasts: BroadcastRecord[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface ExecuteBroadcastOptions {
  /** The number of people the admin saw. Needed until the audience is fixed. */
  expectedCount?: number
  /** Continue a send that started more than 48 hours ago. */
  confirmStale?: boolean
  recordAudit?: RecordAudit
}

export interface ExecuteBroadcastResult {
  broadcastId: string
  status: BroadcastStatus
  isComplete: boolean
  recipientCount: number
  /** `queued`, `skipped` and `notQueued` are for this run only. */
  queued: number
  skipped: number
  /** Could not be queued because of an error. The next run tries them again. */
  notQueued: number
  /** People nobody has tried yet. */
  remaining: number
  totalQueued: number
  totalSkipped: number
  totalFailed: number
  /** What to tell the admin. */
  notice: string
}

interface FixedAudience {
  userIds: string[]
  sourceFilters: AdminUserFilters
}

type Recipient = { id: string; email: string; name: string | null }

/* --- Rules -------------------------------------------------------------- */

const STALE_AFTER_MS = 48 * 60 * 60 * 1000
const PARALLEL_ENQUEUES = 10
/** Leaves room to save progress before the route's 60 second limit. */
const RUN_BUDGET_MS = 40_000

const PORTFOLIO_ACTIVATION_CAMPAIGN_ID = 'portfolio_activation_sep_2026'

/**
 * CQ-02: true for the portfolio activation campaign, whose dedicated runner is disabled.
 * Sending it from here would mail the generic filter audience instead of its own.
 */
export function isPortfolioActivationBroadcast(b: {
  name?: string | null
  template_key?: string | null
  recipient_filters?: unknown
}): boolean {
  const filters = (b.recipient_filters ?? {}) as Record<string, unknown>
  return (
    b.template_key === 'marketing.portfolio_activation' ||
    b.name === PORTFOLIO_ACTIVATION_CAMPAIGN_ID ||
    b.name === 'Prodily Public Portfolio & First Capstone Campaign' ||
    filters.campaignId === PORTFOLIO_ACTIVATION_CAMPAIGN_ID ||
    filters.target === PORTFOLIO_ACTIVATION_CAMPAIGN_ID
  )
}

const now = () => new Date().toISOString()

const notFound = () => new RouteError(404, 'NOT_FOUND', 'This broadcast no longer exists. Refresh the list.')

const wrongStatus = (status: string, message: string) => new RouteError(409, 'INVALID_STATUS', message, { status })

const fixedAudience = (filters: unknown): FixedAudience | null => {
  const stored = filters as Partial<FixedAudience> | null
  return stored?.sourceFilters && Array.isArray(stored.userIds) ? (stored as FixedAudience) : null
}

/** Marketing mail is opt-in; everything else respects the opt-out switches. */
const audienceOptions = (templateKey?: string): UserFilterOptions => ({
  respectEmailOptOut: true,
  requireMarketingOptIn: Boolean(templateKey?.startsWith('marketing.')),
})

/** The stored row as the console shows it: the chosen filters, not the list of ids. */
const toPublic = (row: BroadcastRecord): BroadcastRecord => ({
  ...row,
  recipient_filters: fixedAudience(row.recipient_filters)?.sourceFilters ?? row.recipient_filters,
})

async function loadBroadcast(id: string): Promise<BroadcastRecord | null> {
  const { data, error } = await createServiceRoleClient().from('email_broadcasts').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`Failed to get broadcast: ${error.message}`)
  return data as unknown as BroadcastRecord | null
}

/** The people to write to. The first time, checks them against the number the admin confirmed. */
async function resolveAudience(broadcast: BroadcastRecord, expectedCount?: number): Promise<FixedAudience> {
  const fixed = fixedAudience(broadcast.recipient_filters)
  const audience = fixed ?? {
    userIds: (await queryUserIds(broadcast.recipient_filters, undefined, audienceOptions(broadcast.template_key))).userIds,
    sourceFilters: broadcast.recipient_filters,
  }
  const currentCount = audience.userIds.length
  if (currentCount === 0) {
    throw new RouteError(409, 'AUDIENCE_EMPTY', 'Nobody matches this audience. Change the filters and try again.', { currentCount })
  }
  const isConfirmed = expectedCount === undefined ? fixed !== null : currentCount <= expectedCount
  if (!isConfirmed) {
    throw new RouteError(
      409,
      'AUDIENCE_CHANGED',
      `This email would go to ${people(currentCount)}. Check the number and confirm it to continue.`,
      { currentCount, ...(expectedCount === undefined ? {} : { expectedCount }) }
    )
  }
  return audience
}

function assertNotDisabledCampaign(broadcast: BroadcastRecord): void {
  if (isPortfolioActivationBroadcast(toPublic(broadcast))) {
    throw new RouteError(409, 'CONFLICT', 'The portfolio activation campaign cannot be sent from here.', {
      broadcastId: broadcast.id,
    })
  }
}

function assertNotStale(broadcast: BroadcastRecord, isConfirmed?: boolean): void {
  if (isConfirmed || !broadcast.started_at || !['sending', 'paused'].includes(broadcast.status)) return
  if (Date.now() - Date.parse(broadcast.started_at) < STALE_AFTER_MS) return
  throw new RouteError(
    409,
    'STALE_BROADCAST',
    'This broadcast started more than 48 hours ago and did not finish. Confirm that you still want to send it.',
    { startedAt: broadcast.started_at }
  )
}

/* --- Queue rows --------------------------------------------------------- */

/** Marks a broadcast's waiting emails so the learner site never sends them. */
async function stopWaitingEmails(broadcastId: string): Promise<number> {
  const { count, error } = await createServiceRoleClient()
    .from('email_queue')
    .update(
      { status: 'skipped', skipped_reason: 'broadcast_cancelled', next_retry_at: null, updated_at: now() },
      { count: 'exact' }
    )
    .eq('broadcast_id', broadcastId)
    .in('status', ['pending', 'retrying'])
  if (error) {
    console.error('[BroadcastService] Could not stop waiting emails:', { broadcastId, reason: error.message })
    throw new RouteError(
      503,
      'CANCEL_INCOMPLETE',
      'The broadcast is cancelled, but the emails already in the queue could not be stopped. Cancel it again in a minute.'
    )
  }
  return count ?? 0
}

async function loadQueueRows(broadcastId: string): Promise<Array<{ user_id: string; status: string }>> {
  return fetchAllRows<{ user_id: string; status: string }>((from, to) =>
    createServiceRoleClient()
      .from('email_queue')
      .select('user_id, status')
      .eq('broadcast_id', broadcastId)
      .order('id')
      .range(from, to)
  )
}

interface QueueTotals {
  queued: number
  failed: number
  skipped: number
}

function countQueueRows(rows: Array<{ status: string }>): QueueTotals {
  const failed = rows.filter((row) => (FAILED_EMAIL_STATUSES as readonly string[]).includes(row.status)).length
  const skipped = rows.filter((row) => row.status === 'skipped' || row.status === 'suppressed').length
  return { queued: rows.length - failed - skipped, failed, skipped }
}

/** Records a person who must not get this email, so no later run picks them again. */
async function recordLeftOut(broadcast: BroadcastRecord, person: Recipient, reason: EnqueueRefusal): Promise<boolean> {
  const { error } = await createServiceRoleClient().from('email_queue').insert({
    user_id: person.id,
    to_email: person.email,
    to_name: person.name,
    template_key: broadcast.template_key,
    template_variables: {},
    event_type: 'admin.broadcast',
    priority: PRIORITY_MATRIX.bulk.numericValue,
    status: 'skipped',
    skipped_reason: reason,
    attempt_count: 0,
    max_attempts: PRIORITY_MATRIX.bulk.maxRetries,
    scheduled_at: now(),
    broadcast_id: broadcast.id,
  })
  return !error || error.code === '23505'
}

type Outcome = 'queued' | 'skipped' | 'not_queued' | 'email_off'

async function queueForPerson(
  broadcast: BroadcastRecord,
  person: Recipient,
  preferences: UserNotificationPreferences | undefined
): Promise<Outcome> {
  const result = await enqueueNotificationItem({
    userId: person.id,
    toEmail: person.email,
    toName: person.name || undefined,
    channel: 'email',
    templateKey: broadcast.template_key,
    templateVariables: {
      userName: person.name || person.email.split('@')[0] || 'Learner',
      appUrl: process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || 'https://prodily.app',
    },
    eventId: `broadcast-${broadcast.id}-${person.id}`,
    eventType: 'admin.broadcast',
    category: 'learning',
    priorityLevel: 'bulk',
    broadcastId: broadcast.id,
    preloadedPreferences: preferences,
  })
  if (result.success) return 'queued'
  if (result.refusal === 'paused' || result.refusal === 'switched_off') return 'email_off'
  if (result.refusal === 'duplicate') return 'skipped'
  if (result.refusal === 'suppressed' || result.refusal === 'opted_out') {
    return (await recordLeftOut(broadcast, person, result.refusal)) ? 'skipped' : 'not_queued'
  }
  return 'not_queued'
}

interface RunTally {
  queued: number
  skipped: number
  notQueued: number
  remaining: number
  emailOff: boolean
}

/** Queues the given people until everyone is done, time is up, or the broadcast is stopped. */
async function queueAudience(broadcast: BroadcastRecord, userIds: string[], deadline: number): Promise<RunTally> {
  const supabase = createServiceRoleClient()
  const tally: RunTally = { queued: 0, skipped: 0, notQueued: 0, remaining: userIds.length, emailOff: false }

  for (const ids of chunkIds(userIds)) {
    if (Date.now() > deadline) return tally
    if ((await loadBroadcast(broadcast.id))?.status !== 'sending') return tally

    const { data, error } = await supabase.from('users').select('id, email, name').in('id', ids)
    if (error) throw new Error(`Recipients could not be read: ${error.message}`)
    const preferences = await getBatchUserNotificationPreferences(supabase, ids, { strict: true })

    for (const group of chunkIds((data ?? []) as Recipient[], PARALLEL_ENQUEUES)) {
      const outcomes = await Promise.all(
        group.map((person) => queueForPerson(broadcast, person, preferences.get(person.id)))
      )
      tally.queued += outcomes.filter((outcome) => outcome === 'queued').length
      tally.skipped += outcomes.filter((outcome) => outcome === 'skipped').length
      tally.notQueued += outcomes.filter((outcome) => outcome === 'not_queued').length
      if (outcomes.includes('email_off')) return { ...tally, emailOff: true }
    }
    // Counts the whole chunk: an account deleted since the audience was fixed has nobody to write to.
    tally.remaining -= ids.length
  }
  return tally
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

function describeRun(status: BroadcastStatus, tally: RunTally, queueNotice: string): string {
  if (status === 'cancelled') {
    return 'This broadcast was cancelled while it was being sent. Emails still waiting will not go out.'
  }
  const parts = [`${tally.queued} ${tally.queued === 1 ? 'email' : 'emails'} queued.`]
  if (tally.skipped > 0) parts.push(`${people(tally.skipped)} left out because they unsubscribed or already have this email.`)
  if (tally.emailOff) parts.push('Sending stopped because this email was paused or switched off. Turn it back on, then send again.')
  if (tally.notQueued > 0) parts.push(`${people(tally.notQueued)} could not be added because of an error. Send again to retry them.`)
  if (!tally.emailOff && tally.remaining > 0) parts.push(`${people(tally.remaining)} still to go. Send again to continue.`)
  if (queueNotice) parts.push(queueNotice)
  return parts.join(' ')
}

/* --- Writes on the broadcast row ---------------------------------------- */

/** Takes the broadcast for this run and stores the audience in the same write. */
async function claim(broadcast: BroadcastRecord, audience: FixedAudience): Promise<void> {
  const { count, error } = await createServiceRoleClient()
    .from('email_broadcasts')
    .update(
      {
        status: 'sending',
        last_batch_index: broadcast.last_batch_index + 1,
        started_at: broadcast.started_at ?? now(),
        recipient_filters: audience as unknown as Json,
        total_recipients: audience.userIds.length,
        updated_at: now(),
      },
      { count: 'exact' }
    )
    .eq('id', broadcast.id)
    .eq('last_batch_index', broadcast.last_batch_index)
    .eq('status', broadcast.status)
  if (error) throw new Error(`Failed to start the broadcast: ${error.message}`)
  if (!count) {
    throw wrongStatus(
      broadcast.status,
      'This broadcast is already being sent or was just changed. Refresh to see where it is.'
    )
  }
}

/** Never writes over a cancel: when one came in during the run, its new emails are stopped too. */
async function saveProgress(id: string, next: BroadcastStatus, totals: QueueTotals): Promise<BroadcastStatus> {
  const { count, error } = await createServiceRoleClient()
    .from('email_broadcasts')
    .update(
      {
        status: next,
        sent_count: totals.queued,
        failed_count: totals.failed,
        skipped_count: totals.skipped,
        completed_at: next === 'completed' ? now() : null,
        updated_at: now(),
      },
      { count: 'exact' }
    )
    .eq('id', id)
    .eq('status', 'sending')
  if (error) throw new Error(`The emails are queued, but the progress was not saved: ${error.message}`)
  if (count) return next

  const current = await loadBroadcast(id)
  if (current?.status === 'cancelled') await stopWaitingEmails(id)
  return current?.status ?? 'cancelled'
}

async function markCancelled(id: string): Promise<void> {
  const { error } = await createServiceRoleClient()
    .from('email_broadcasts')
    .update({ status: 'cancelled', scheduled_at: null, updated_at: now() })
    .eq('id', id)
  if (error) throw new Error(`Failed to cancel broadcast: ${error.message}`)
}

async function refuseNotDraft(id: string, message: string): Promise<never> {
  const existing = await loadBroadcast(id)
  throw existing ? wrongStatus(existing.status, message) : notFound()
}

/* --- Service ------------------------------------------------------------ */

export class BroadcastService {
  /** All broadcasts, newest first. */
  static async listBroadcasts(page = 1, pageSize = 25): Promise<BroadcastListResult> {
    const offset = (page - 1) * pageSize
    const { data, count, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + pageSize - 1)
    if (error) throw new Error(`Failed to list broadcasts: ${error.message}`)

    const total = count ?? 0
    return {
      broadcasts: ((data ?? []) as unknown as BroadcastRecord[]).map(toPublic),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  static async getBroadcast(id: string): Promise<BroadcastRecord | null> {
    const row = await loadBroadcast(id)
    return row && toPublic(row)
  }

  /** Saves a new draft. */
  static async createBroadcast(input: CreateBroadcastInput): Promise<BroadcastRecord> {
    const { data, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .insert({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        template_key: input.template_key,
        batch_size: input.batch_size ?? 100,
        status: 'draft',
        recipient_filters: (input.recipient_filters ?? {}) as Json,
        created_by: input.created_by || null,
      })
      .select('*')
      .single()
    if (error) throw new Error(`Failed to create broadcast: ${error.message}`)
    return data as unknown as BroadcastRecord
  }

  /** Changes a draft. Refused in every other status. */
  static async updateBroadcast(id: string, input: UpdateBroadcastInput): Promise<void> {
    assertNoSubjectOverride(input.subject_override)
    const patch: Record<string, unknown> = { updated_at: now() }
    if (input.name !== undefined) patch.name = input.name.trim()
    if (input.description !== undefined) patch.description = input.description.trim() || null
    if (input.template_key !== undefined) patch.template_key = input.template_key
    if (input.subject_override !== undefined) patch.subject_override = null
    if (input.batch_size !== undefined) patch.batch_size = input.batch_size
    if (input.recipient_filters !== undefined) patch.recipient_filters = input.recipient_filters

    const { count, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .update(patch as never, { count: 'exact' })
      .eq('id', id)
      .eq('status', 'draft')
    if (error) throw new Error(`Failed to update broadcast: ${error.message}`)
    if (!count) await refuseNotDraft(id, 'Only a draft can be changed. Create a new broadcast instead.')
  }

  /** Deletes a draft. Refused in every other status. */
  static async deleteBroadcast(id: string, recordAudit?: RecordAudit): Promise<void> {
    const refusal = 'Only a draft can be deleted. Cancel this broadcast instead.'
    const broadcast = await loadBroadcast(id)
    if (broadcast?.status !== 'draft') return refuseNotDraft(id, refusal)
    await recordAudit?.({ name: broadcast.name })
    const { count, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('status', 'draft')
    if (error) throw new Error(`Failed to delete broadcast: ${error.message}`)
    if (!count) await refuseNotDraft(id, refusal)
  }

  /** Fixes the audience and hands the broadcast to the learner site, which sends it when it is due. */
  static async scheduleBroadcast(
    id: string,
    scheduledAt: string,
    { expectedCount, recordAudit }: Pick<ExecuteBroadcastOptions, 'expectedCount' | 'recordAudit'> = {}
  ): Promise<{ recipientCount: number }> {
    const due = Date.parse(scheduledAt)
    if (Number.isNaN(due) || due <= Date.now()) {
      throw new RouteError(400, 'VALIDATION', 'Pick a date and time in the future.')
    }
    const broadcast = await loadBroadcast(id)
    if (!broadcast) throw notFound()
    if (!['draft', 'scheduled'].includes(broadcast.status)) {
      throw wrongStatus(broadcast.status, 'Only a draft or a scheduled broadcast can be scheduled.')
    }
    assertNotDisabledCampaign(broadcast)
    await assertBroadcastTemplate(broadcast)
    const audience = await resolveAudience(broadcast, expectedCount)
    await recordAudit?.({ scheduledAt, recipientCount: audience.userIds.length })

    const { count, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .update(
        {
          status: 'scheduled',
          scheduled_at: new Date(due).toISOString(),
          recipient_filters: audience as unknown as Json,
          total_recipients: audience.userIds.length,
          updated_at: now(),
        },
        { count: 'exact' }
      )
      .eq('id', id)
      .eq('status', broadcast.status)
      .eq('last_batch_index', broadcast.last_batch_index)
    if (error) throw new Error(`Failed to schedule broadcast: ${error.message}`)
    if (!count) {
      throw wrongStatus(broadcast.status, 'This broadcast changed while you were scheduling it. Refresh and try again.')
    }
    return { recipientCount: audience.userIds.length }
  }

  /**
   * Cancels a broadcast and stops its waiting emails. Safe to run again: that is how a half
   * finished cancel is completed. Emails the learner site is sending at this moment still go out.
   */
  static async cancelBroadcast(id: string): Promise<{ stoppedEmails: number }> {
    const broadcast = await loadBroadcast(id)
    if (!broadcast) throw notFound()

    const isOver = broadcast.status === 'completed' || broadcast.status === 'failed'
    // Status first: a send that is running checks it and stops adding emails.
    if (!isOver && broadcast.status !== 'cancelled') await markCancelled(id)
    const stoppedEmails = await stopWaitingEmails(id)
    if (isOver && stoppedEmails === 0) {
      throw wrongStatus(
        broadcast.status,
        'This broadcast is already over and no emails are waiting, so there is nothing to cancel.'
      )
    }
    if (isOver) await markCancelled(id)
    return { stoppedEmails }
  }

  /** How many people would get it, leaving out everyone who unsubscribed or opted out. */
  static async previewRecipientCount(filters: AdminUserFilters, templateKey?: string): Promise<number> {
    return countMatchingUsers(filters, undefined, audienceOptions(templateKey))
  }

  static async previewRecipientSample(
    filters: AdminUserFilters,
    limit = 50,
    templateKey?: string
  ): Promise<SampledUser[]> {
    return sampleMatchingUsers(filters, limit, undefined, audienceOptions(templateKey))
  }

  /**
   * Queues the broadcast for everyone who does not have it yet. Safe to run again after a
   * timeout or an error: the database allows one email per person and broadcast.
   */
  static async executeBroadcast(id: string, options: ExecuteBroadcastOptions = {}): Promise<ExecuteBroadcastResult> {
    const deadline = Date.now() + RUN_BUDGET_MS
    const broadcast = await loadBroadcast(id)
    if (!broadcast) throw notFound()
    if (!['draft', 'scheduled', 'sending', 'paused'].includes(broadcast.status)) {
      throw wrongStatus(broadcast.status, 'This broadcast is already over. Create a new one to send again.')
    }
    assertNotDisabledCampaign(broadcast)
    assertNotStale(broadcast, options.confirmStale)
    await assertBroadcastTemplate(broadcast)
    const audience = await resolveAudience(broadcast, options.expectedCount)
    await options.recordAudit?.({ recipientCount: audience.userIds.length, previousStatus: broadcast.status })

    await claim(broadcast, audience)
    const alreadyHandled = new Set((await loadQueueRows(id)).map((row) => row.user_id))
    const waiting = audience.userIds.filter((userId) => !alreadyHandled.has(userId))
    const tally = await queueAudience(broadcast, waiting, deadline)

    const isDone = tally.remaining === 0 && tally.notQueued === 0 && !tally.emailOff
    const totals = countQueueRows(await loadQueueRows(id))
    const status = await saveProgress(id, tally.emailOff ? 'paused' : isDone ? 'completed' : 'sending', totals)
    const queueNotice = status !== 'cancelled' && tally.queued > 0 ? emailQueueNotice(await runEmailQueue()) : ''

    return {
      broadcastId: id,
      status,
      isComplete: status === 'completed',
      recipientCount: audience.userIds.length,
      queued: tally.queued,
      skipped: tally.skipped,
      notQueued: tally.notQueued,
      remaining: tally.remaining,
      totalQueued: totals.queued,
      totalSkipped: totals.skipped,
      totalFailed: totals.failed,
      notice: describeRun(status, tally, queueNotice),
    }
  }
}
