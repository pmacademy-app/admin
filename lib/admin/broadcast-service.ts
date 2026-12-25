/**
 * Email broadcasts.
 *
 * The audience is worked out once, when a broadcast is scheduled or first sent, and stored as
 * `{ userIds, sourceFilters }`. From then on the list of people cannot change: the admin
 * confirmed a number, and that is who gets the email. The learner site reads the same shape
 * when it sends a scheduled broadcast.
 *
 * This app puts the emails in the queue. The learner site sends them. `broadcast-state.ts` says
 * how the two share a row.
 */

import { createServiceRoleClient } from '@/lib/supabase'
import { RouteError } from '@/lib/api/with-route'
import { fetchAllRows } from '@/lib/db/pagination'
import { PRIORITY_MATRIX } from '@/lib/notifications/constants'
import { getBatchUserNotificationPreferences } from '@/lib/notifications/preferences/defaults'
import type { UserNotificationPreferences } from '@/lib/notifications/preferences/types'
import { enqueueNotificationItem, type EnqueueRefusal } from '@/lib/notifications/queue/processor'
import type { Json } from '@/types/database'
import {
  audienceBeforeCancel,
  campaignOf,
  chosenFilters,
  fixedAudience,
  isSentFromHere,
  statusOf,
  storedCancel,
  storedProgress,
  type BroadcastStatus,
  type FixedAudience,
} from './broadcast-state'
import { CAMPAIGN_TEMPLATE, REPEAT_TEXT, type CampaignContent, type Repeat } from './campaign'
import type { RecordAudit } from './comms-route'
import { emailQueueNotice, runEmailQueue } from './cron-trigger'
import { readNumberedPage } from './numbered-page'
import { FAILED_EMAIL_STATUSES } from './ops-signals'
import { assertUnchanged } from './seen-version'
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

export type { BroadcastStatus }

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
  /** The text of a campaign. */
  content?: CampaignContent | null
  /** The next one is added when this one is done. */
  repeat?: Repeat | null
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
  content?: CampaignContent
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
  content?: CampaignContent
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
  /** `updated_at` of the broadcast the admin saw. */
  expectedUpdatedAt?: string
  /** `liveUpdatedAt` of the template the admin saw. Null for a built-in text nobody edited. */
  expectedTemplateUpdatedAt?: string | null
  recordAudit?: RecordAudit
}

export interface ScheduleBroadcastOptions extends Omit<ExecuteBroadcastOptions, 'confirmStale'> {
  /** Left out keeps what is stored, `null` ends the repeat. */
  repeat?: Repeat | null
}

export interface CancelBroadcastResult {
  /** Waiting emails that will not go out. */
  stoppedEmails: number
  /** Emails the learner site had already picked up. A few of them may still arrive. */
  inFlightEmails: number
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

type Recipient = { id: string; email: string; name: string | null }

/* --- Rules -------------------------------------------------------------- */

const STALE_AFTER_MS = 48 * 60 * 60 * 1000
/** The learner site returns to a broadcast every 5 minutes. After two missed runs it is stuck. */
const LEARNER_RUN_MS = 10 * 60 * 1000
const PARALLEL_WRITES = 10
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

/** Marketing mail is opt-in; everything else respects the opt-out switches. */
const audienceOptions = (templateKey?: string): UserFilterOptions => ({
  respectEmailOptOut: true,
  // A campaign follows the learning setting like every other broadcast.
  requireMarketingOptIn: Boolean(templateKey?.startsWith('marketing.')) && templateKey !== CAMPAIGN_TEMPLATE,
})

/** A campaign's text on another template would never be shown, so it is refused. */
function assertContentFits(templateKey: string, content?: CampaignContent): void {
  if (content && templateKey !== CAMPAIGN_TEMPLATE) {
    throw new RouteError(400, 'VALIDATION', 'Only a campaign has its own subject and text.')
  }
}

const storedDraft = (filters: AdminUserFilters, content?: CampaignContent | null) =>
  ({ ...filters, ...(content && { content }) }) as unknown as Json

/** The stored row as the console shows it: the real status, and the chosen filters, not the ids. */
const toPublic = (row: BroadcastRecord): BroadcastRecord => ({
  ...row,
  status: statusOf(row),
  recipient_filters: chosenFilters(row.recipient_filters),
  ...campaignOf(row.recipient_filters),
})

/** The stored row, with its real status. */
async function loadBroadcast(id: string): Promise<BroadcastRecord | null> {
  const { data, error } = await createServiceRoleClient().from('email_broadcasts').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`Failed to get broadcast: ${error.message}`)
  return data && ({ ...data, status: statusOf(data) } as unknown as BroadcastRecord)
}

/** The people to write to: the stored list, or everyone who matches the filters now. */
async function findAudience(broadcast: BroadcastRecord): Promise<FixedAudience> {
  let audience = fixedAudience(broadcast.recipient_filters)
  if (!audience) {
    const sourceFilters = chosenFilters(broadcast.recipient_filters)
    const { userIds } = await queryUserIds(sourceFilters, undefined, audienceOptions(broadcast.template_key))
    audience = { userIds, sourceFilters }
  }
  if (audience.userIds.length > 0) return audience
  throw new RouteError(409, 'AUDIENCE_EMPTY', 'Nobody matches this audience. Change the filters and try again.', { currentCount: 0 })
}

/** The first time, there may not be more people than the admin saw. */
function assertConfirmed(broadcast: BroadcastRecord, currentCount: number, expectedCount?: number): void {
  const isFixed = fixedAudience(broadcast.recipient_filters) !== null
  if (expectedCount === undefined ? isFixed : currentCount <= expectedCount) return
  throw new RouteError(
    409,
    'AUDIENCE_CHANGED',
    `This email would go to ${people(currentCount)}. Check the number and confirm it to continue.`,
    { currentCount, ...(expectedCount === undefined ? {} : { expectedCount }) }
  )
}

function assertSameBroadcast(broadcast: BroadcastRecord, seen?: string): void {
  const message = 'This broadcast changed after you opened it. Refresh, check it, then try again.'
  assertUnchanged('updatedAt', broadcast.updated_at, seen, message)
}

/** Two sites working through one broadcast would overwrite each other's status. */
function assertNotAtLearnerSite(broadcast: BroadcastRecord): void {
  if (broadcast.status !== 'sending' || isSentFromHere(broadcast.recipient_filters)) return
  if (Date.now() - Date.parse(broadcast.updated_at) >= LEARNER_RUN_MS) return
  throw wrongStatus(
    broadcast.status,
    'The learner site is sending this broadcast right now and finishes it by itself. Check again in 10 minutes.'
  )
}

function assertNotDisabledCampaign(broadcast: BroadcastRecord): void {
  if (isPortfolioActivationBroadcast(toPublic(broadcast))) {
    throw new RouteError(409, 'CONFLICT', 'The portfolio activation campaign cannot be sent from here.', {
      broadcastId: broadcast.id,
    })
  }
}

function assertNotStale(broadcast: BroadcastRecord, isConfirmed?: boolean): void {
  if (isConfirmed || !['sending', 'paused', 'failed'].includes(broadcast.status)) return
  const startedAt = broadcast.started_at ?? broadcast.updated_at
  if (Date.now() - Date.parse(startedAt) < STALE_AFTER_MS) return
  throw new RouteError(
    409,
    'STALE_BROADCAST',
    'This broadcast started more than 48 hours ago and did not finish. Confirm that you still want to send it.',
    { startedAt }
  )
}

/* --- Queue rows --------------------------------------------------------- */

const WAITING_EMAILS = ['pending', 'retrying']
/** Each round catches what the learner site put back during the one before. */
const MAX_STOP_ROUNDS = 5

const cancelIncomplete = () =>
  new RouteError(
    503,
    'CANCEL_INCOMPLETE',
    'The broadcast is cancelled, but the emails already in the queue could not be stopped. Cancel it again in a minute.'
  )

async function hasOpenEmails(broadcastId: string): Promise<boolean> {
  const { count, error } = await createServiceRoleClient()
    .from('email_queue')
    .select('id', { count: 'exact', head: true })
    .eq('broadcast_id', broadcastId)
    .in('status', [...WAITING_EMAILS, 'processing'])
  if (error) throw new Error(`The emails of this broadcast could not be read: ${error.message}`)
  return Boolean(count)
}

/** Takes emails out of the queue for good: neither site picks up a skipped row again. */
async function skipEmails(broadcastId: string, statuses: string[], reason: string): Promise<number> {
  const { count, error } = await createServiceRoleClient()
    .from('email_queue')
    .update(
      { status: 'skipped', skipped_reason: reason, next_retry_at: null, processing_at: null, updated_at: now() },
      { count: 'exact' }
    )
    .eq('broadcast_id', broadcastId)
    .in('status', statuses)
  if (error) {
    console.error('[BroadcastService] Could not stop waiting emails:', { broadcastId, reason: error.message })
    throw cancelIncomplete()
  }
  return count ?? 0
}

/**
 * Stops every email that is not finished. One the learner site has picked up may already be on
 * its way, so those are counted apart. As a skipped row it can no longer be put back for later.
 */
async function stopOpenEmails(broadcastId: string): Promise<CancelBroadcastResult> {
  const result: CancelBroadcastResult = { stoppedEmails: 0, inFlightEmails: 0 }
  for (let round = 0; round < MAX_STOP_ROUNDS; round++) {
    result.stoppedEmails += await skipEmails(broadcastId, WAITING_EMAILS, 'broadcast_cancelled')
    result.inFlightEmails += await skipEmails(broadcastId, ['processing'], 'broadcast_cancelled_in_flight')
    // An email can move from one of these lists to the other in between, so look at both at once.
    if (!(await hasOpenEmails(broadcastId).catch(() => true))) return result
  }
  throw cancelIncomplete()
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

async function loadRecipients(ids: string[]): Promise<Recipient[]> {
  const { data, error } = await createServiceRoleClient().from('users').select('id, email, name').in('id', ids)
  if (error) throw new Error(`Recipients could not be read: ${error.message}`)
  return data
}

/** Records a person who must not get this email. The database then refuses an email for them. */
async function recordLeftOut(
  broadcast: BroadcastRecord,
  person: Recipient,
  reason: EnqueueRefusal | 'broadcast_cancelled'
): Promise<boolean> {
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

/**
 * Keeps a batch that is still running from adding emails to a cancelled broadcast: everyone who
 * has none yet gets a skipped row. False when that did not work for everyone.
 */
async function blockAudience(broadcast: BroadcastRecord): Promise<boolean> {
  try {
    const userIds =
      audienceBeforeCancel(broadcast.recipient_filters) ??
      (await queryUserIds(toPublic(broadcast).recipient_filters)).userIds
    const handled = new Set((await loadQueueRows(broadcast.id)).map((row) => row.user_id))
    for (const ids of chunkIds(userIds.filter((userId) => !handled.has(userId)))) {
      for (const group of chunkIds(await loadRecipients(ids), PARALLEL_WRITES)) {
        const results = await Promise.all(group.map((person) => recordLeftOut(broadcast, person, 'broadcast_cancelled')))
        if (results.includes(false)) return false
      }
    }
    return true
  } catch (err) {
    console.error('[BroadcastService] Could not block the audience:', { broadcastId: broadcast.id, err })
    return false
  }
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
      ...campaignOf(broadcast.recipient_filters).content,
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
  const tally: RunTally = { queued: 0, skipped: 0, notQueued: 0, remaining: userIds.length, emailOff: false }

  for (const ids of chunkIds(userIds)) {
    if (Date.now() > deadline) return tally
    if ((await loadBroadcast(broadcast.id))?.status !== 'sending') return tally

    const recipients = await loadRecipients(ids)
    const preferences = await getBatchUserNotificationPreferences(createServiceRoleClient(), ids, { strict: true })

    for (const group of chunkIds(recipients, PARALLEL_WRITES)) {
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

function describeRun(status: BroadcastStatus, tally: RunTally, queueNotice: string, endedRepeat: Repeat | null): string {
  if (status === 'cancelled') {
    return 'This broadcast was cancelled while it was being sent. Emails still waiting will not go out.'
  }
  const parts = [`${tally.queued} ${tally.queued === 1 ? 'email' : 'emails'} queued.`]
  if (tally.skipped > 0) parts.push(`${people(tally.skipped)} left out because they unsubscribed or already have this email.`)
  if (tally.emailOff) parts.push('Sending stopped because this email was paused or switched off. Turn it back on, then send again.')
  if (tally.notQueued > 0) parts.push(`${people(tally.notQueued)} could not be added because of an error. Send again to retry them.`)
  if (!tally.emailOff && tally.remaining > 0) parts.push(`${people(tally.remaining)} still to go. Send again to continue.`)
  if (endedRepeat) {
    parts.push(`It was sent from here, so it no longer repeats ${REPEAT_TEXT[endedRepeat]}. Schedule a new one to repeat it.`)
  }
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
        ...storedProgress('sending', audience, campaignOf(broadcast.recipient_filters).content),
        last_batch_index: broadcast.last_batch_index + 1,
        started_at: broadcast.started_at ?? now(),
        total_recipients: audience.userIds.length,
        updated_at: now(),
      },
      { count: 'exact' }
    )
    .eq('id', broadcast.id)
    .eq('last_batch_index', broadcast.last_batch_index)
    .eq('updated_at', broadcast.updated_at)
  if (error) throw new Error(`Failed to start the broadcast: ${error.message}`)
  if (!count) {
    throw wrongStatus(
      broadcast.status,
      'This broadcast is already being sent or was just changed. Refresh to see where it is.'
    )
  }
}

/** Never writes over a cancel: when one came in during the run, its new emails are stopped too. */
async function saveProgress(
  id: string,
  next: BroadcastStatus,
  audience: FixedAudience,
  totals: QueueTotals,
  content: CampaignContent | null
): Promise<BroadcastStatus> {
  const { count, error } = await createServiceRoleClient()
    .from('email_broadcasts')
    .update(
      {
        ...storedProgress(next, audience, content),
        sent_count: totals.queued,
        failed_count: totals.failed,
        skipped_count: totals.skipped,
        completed_at: next === 'completed' ? now() : null,
        updated_at: now(),
      },
      { count: 'exact' }
    )
    .eq('id', id)
    .eq('status', storedProgress('sending', audience).status)
  if (error) throw new Error(`The emails are queued, but the progress was not saved: ${error.message}`)
  if (count) return next

  const current = await loadBroadcast(id)
  if (current?.status === 'cancelled') await stopOpenEmails(id)
  return current?.status ?? 'cancelled'
}

/** Answers whether a run had started by then. */
async function markCancelled(broadcast: BroadcastRecord): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from('email_broadcasts')
    .update({
      ...storedCancel(broadcast.recipient_filters, now()),
      scheduled_at: null,
      // A run that has read the row but not claimed it yet loses its claim.
      last_batch_index: broadcast.last_batch_index + 1,
      updated_at: now(),
    })
    .eq('id', broadcast.id)
    .select('started_at')
    .single()
  if (error) throw new Error(`Failed to cancel broadcast: ${error.message}`)
  return data.started_at !== null
}

async function refuseNotDraft(id: string, message: string): Promise<never> {
  const existing = await loadBroadcast(id)
  throw existing ? wrongStatus(existing.status, message) : notFound()
}

/* --- Service ------------------------------------------------------------ */

export class BroadcastService {
  /** All broadcasts, newest first. A page past the end gives the last page. */
  static async listBroadcasts(page = 1, pageSize = 25): Promise<BroadcastListResult> {
    const { rows, ...paging } = await readNumberedPage<BroadcastRecord>(
      () =>
        createServiceRoleClient()
          .from('email_broadcasts')
          .select('*', { count: 'exact' })
          .order('created_at', { ascending: false })
          .order('id'),
      page,
      pageSize
    )
    return { broadcasts: rows.map(toPublic), ...paging }
  }

  static async getBroadcast(id: string): Promise<BroadcastRecord | null> {
    const row = await loadBroadcast(id)
    return row && toPublic(row)
  }

  /** Saves a new draft. */
  static async createBroadcast(input: CreateBroadcastInput): Promise<BroadcastRecord> {
    assertContentFits(input.template_key, input.content)
    const { data, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .insert({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        template_key: input.template_key,
        batch_size: input.batch_size ?? 100,
        status: 'draft',
        recipient_filters: storedDraft(input.recipient_filters ?? {}, input.content),
        created_by: input.created_by || null,
      })
      .select('*')
      .single()
    if (error) throw new Error(`Failed to create broadcast: ${error.message}`)
    return toPublic(data as unknown as BroadcastRecord)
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
    if ([input.recipient_filters, input.template_key, input.content].some((value) => value !== undefined)) {
      // The text lives next to the audience, so one is never written without the other.
      const existing = await loadBroadcast(id)
      if (!existing) throw notFound()
      const templateKey = input.template_key ?? existing.template_key
      assertContentFits(templateKey, input.content)
      const content =
        templateKey === CAMPAIGN_TEMPLATE ? (input.content ?? campaignOf(existing.recipient_filters).content) : null
      patch.recipient_filters = storedDraft(input.recipient_filters ?? chosenFilters(existing.recipient_filters), content)
    }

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
    { expectedCount, expectedUpdatedAt, expectedTemplateUpdatedAt, recordAudit, repeat }: ScheduleBroadcastOptions = {}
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
    assertSameBroadcast(broadcast, expectedUpdatedAt)
    assertNotDisabledCampaign(broadcast)
    await assertBroadcastTemplate(broadcast, expectedTemplateUpdatedAt)
    const audience = await findAudience(broadcast)
    const recipientCount = audience.userIds.length
    assertConfirmed(broadcast, recipientCount, expectedCount)
    const stored = campaignOf(broadcast.recipient_filters)
    const nextRepeat = repeat === undefined ? stored.repeat : repeat
    await recordAudit?.({ scheduledAt, recipientCount, ...(nextRepeat && { repeat: nextRepeat }) })

    const { count, error } = await createServiceRoleClient()
      .from('email_broadcasts')
      .update(
        {
          status: 'scheduled',
          scheduled_at: new Date(due).toISOString(),
          recipient_filters: {
            ...audience,
            ...(stored.content && { content: stored.content }),
            ...(nextRepeat && { repeat: nextRepeat }),
          } as unknown as Json,
          total_recipients: recipientCount,
          updated_at: now(),
        },
        { count: 'exact' }
      )
      .eq('id', id)
      .eq('last_batch_index', broadcast.last_batch_index)
      .eq('updated_at', broadcast.updated_at)
    if (error) throw new Error(`Failed to schedule broadcast: ${error.message}`)
    if (!count) {
      throw wrongStatus(broadcast.status, 'This broadcast changed while you were scheduling it. Refresh and try again.')
    }
    return { recipientCount }
  }

  /**
   * Cancels a broadcast and stops its open emails. Safe to run again: that is how a half
   * finished cancel is completed.
   */
  static async cancelBroadcast(id: string): Promise<CancelBroadcastResult> {
    const broadcast = await loadBroadcast(id)
    if (!broadcast) throw notFound()
    if (broadcast.status === 'completed' && !(await hasOpenEmails(id))) {
      throw wrongStatus(
        broadcast.status,
        'This broadcast is already over and no emails are waiting, so there is nothing to cancel.'
      )
    }
    // Status first: a send from this app checks it and stops adding emails.
    const hasStarted = await markCancelled(broadcast)
    // The learner site does not check it, so a batch of its own has to find everyone taken.
    const mayBeRunning = hasStarted && ['scheduled', 'sending', 'cancelled'].includes(broadcast.status)
    const isBlocked = !mayBeRunning || (await blockAudience(broadcast))
    const result = await stopOpenEmails(id)
    if (!isBlocked) throw cancelIncomplete()
    return result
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
    if (broadcast.status === 'completed' || broadcast.status === 'cancelled') {
      throw wrongStatus(broadcast.status, 'This broadcast is already over. Create a new one to send again.')
    }
    assertNotAtLearnerSite(broadcast)
    assertSameBroadcast(broadcast, options.expectedUpdatedAt)
    assertNotDisabledCampaign(broadcast)
    assertNotStale(broadcast, options.confirmStale)
    await assertBroadcastTemplate(broadcast, options.expectedTemplateUpdatedAt)
    const audience = await findAudience(broadcast)
    assertConfirmed(broadcast, audience.userIds.length, options.expectedCount)
    await options.recordAudit?.({ recipientCount: audience.userIds.length, previousStatus: broadcast.status })

    await claim(broadcast, audience)
    const alreadyHandled = new Set((await loadQueueRows(id)).map((row) => row.user_id))
    const waiting = audience.userIds.filter((userId) => !alreadyHandled.has(userId))
    const tally = await queueAudience(broadcast, waiting, deadline)

    const isDone = tally.remaining === 0 && tally.notQueued === 0 && !tally.emailOff
    const totals = countQueueRows(await loadQueueRows(id))
    const next = tally.emailOff ? 'paused' : isDone ? 'completed' : 'sending'
    const { content, repeat } = campaignOf(broadcast.recipient_filters)
    const status = await saveProgress(id, next, audience, totals, content)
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
      notice: describeRun(status, tally, queueNotice, repeat),
    }
  }
}
