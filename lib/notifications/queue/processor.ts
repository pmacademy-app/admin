/**
 * Puts learner emails into `email_queue`.
 *
 * This app only queues. The learner site sends the queue with its own copy of this module, on
 * a schedule and when `triggerLearnerCron('process-email-queue')` asks for it.
 */
import type { NotificationPriorityLevel, NotificationChannel, NotificationCategory } from '../types'
import { PRIORITY_MATRIX } from '../constants'
import { globalFeatureFlagService } from '../feature-flags/service'
import {
  isChannelEnabledByPreferences,
  getResolvedUserNotificationPreferences,
} from '../preferences/defaults'
import type { UserNotificationPreferences } from '../preferences/types'
import { globalPriorityMatrix } from '../priority/matrix'
import { triggerLearnerCron } from '@/lib/admin/cron-trigger'
import { sanitizeStructuredPayload, maskEmailAddress } from '@/lib/monitoring/redaction'
import { createServiceRoleClient } from '@/lib/supabase'
import { EmailAutomationsService } from '../automations/service'
import type { EmailAutomationKey } from '../automations/types'
import { regularPriority } from '../email-lanes'
import { log } from '@/lib/monitoring/log'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * The value `email_queue.event_id` holds for an event id. The column is a uuid foreign
 * key, so only a UUID is stored; any other id (most dispatcher ids are strings such as
 * `badge-<user>-<key>`) is stored as null.
 */
function toStoredEventId(eventId: string | undefined): string | null {
  return eventId && UUID_PATTERN.test(eventId) ? eventId : null
}

export interface EnqueueNotificationParams {
  userId: string
  toEmail: string
  toName?: string
  channel: NotificationChannel
  templateKey: string
  templateVariables: Record<string, unknown>
  eventId?: string
  eventType: string
  category: NotificationCategory
  priorityLevel?: NotificationPriorityLevel
  /** Optional broadcast ID — tags the email_queue row for deduplication and stats. */
  broadcastId?: string
  /**
   * Pre-resolved notification preferences for batch enqueueing to eliminate N+1 queries.
   */
  preloadedPreferences?: UserNotificationPreferences
  /**
   * Logical identity of this message, unique across `email_queue`.
   *
   * When set, duplicate prevention is enforced by a unique index instead of by a
   * SELECT-then-INSERT: concurrent callers race on the insert and exactly one wins.
   * The previous check could not do this — two simultaneous registrations both read
   * "no existing row" and both queued a welcome email, and once two rows existed the
   * `.maybeSingle()` lookup errored, the error was discarded, and every later attempt
   * inserted another copy.
   */
  idempotencyKey?: string
  /** Set when the caller starts the queue run itself, after queueing everything. */
  skipQueueRun?: boolean
}

/** Why nothing was queued. The first four are decisions about the recipient or the settings. */
export type EnqueueRefusal =
  | 'switched_off'
  | 'paused'
  | 'suppressed'
  | 'opted_out'
  | 'duplicate'
  | 'check_failed'
  | 'insert_failed'

export interface EnqueueResult {
  success: boolean
  queueId?: string
  reason?: string
  refusal?: EnqueueRefusal
  duplicate?: true
}

/**
 * Enqueues a notification item into the persistent Supabase database table `email_queue`.
 * Validates Feature Flags, Admin Automations, Global Pause, User Preferences, and Duplicate Prevention.
 */
export async function enqueueNotificationItem(
  params: EnqueueNotificationParams
): Promise<EnqueueResult> {
  const priorityLevel = params.priorityLevel || 'medium'
  const priorityDef = PRIORITY_MATRIX[priorityLevel]
  const supabase = createServiceRoleClient()

  // 1. Feature Flag Check — read through to the persisted flag set so an admin
  // disabling EMAIL_ENABLED actually stops enqueueing on every serverless instance.
  const emailEnabled = await globalFeatureFlagService.isEnabledAsync('EMAIL_ENABLED')
  if (params.channel === 'email' && !emailEnabled) {
    await recordSkippedEvent(supabase, params, 'email_system_disabled_via_flags')
    return { success: false, refusal: 'switched_off', reason: 'Email system is disabled via Feature Flags' }
  }

  // 2. Admin Automation Toggle Check (Non-critical emails only)
  const isCritical = params.templateKey === 'auth.verify_email' || params.templateKey === 'auth.password_reset'
  if (!isCritical) {
    let isAutomationEnabled: boolean
    let isGlobalPause: boolean
    try {
      isAutomationEnabled = await EmailAutomationsService.isAutomationEnabled(params.templateKey as EmailAutomationKey)
      isGlobalPause = await EmailAutomationsService.isGlobalPauseActive()
    } catch {
      await recordSkippedEvent(supabase, params, 'email_settings_read_failed')
      return { success: false, refusal: 'check_failed', reason: 'Email settings could not be read; send blocked' }
    }
    if (!isAutomationEnabled) {
      await recordSkippedEvent(supabase, params, `automation_disabled:${params.templateKey}`)
      return { success: false, refusal: 'switched_off', reason: `Admin email automation for '${params.templateKey}' is disabled` }
    }
    if (isGlobalPause) {
      await recordSkippedEvent(supabase, params, 'global_pause_active')
      return { success: false, refusal: 'paused', reason: 'Global non-critical email pause is active' }
    }
  }

  // 3. Suppression Check (Non-critical emails only)
  //
  // Fails closed: when the read errors we cannot tell whether the address unsubscribed or
  // bounced, so the send is blocked rather than treated as "not suppressed" (CQ-03).
  if (!isCritical && params.channel === 'email' && params.toEmail) {
    let suppressed = false
    let readFailed = false
    try {
      const { data: suppression, error: suppressionError } = await supabase
        .from('email_suppressions')
        .select('id')
        .eq('email', params.toEmail.trim().toLowerCase())
        .maybeSingle()

      if (suppressionError) {
        readFailed = true
      } else {
        suppressed = Boolean(suppression && (suppression as { id: string }).id)
      }
    } catch {
      readFailed = true
    }

    if (readFailed) {
      await recordSkippedEvent(supabase, params, 'suppression_check_failed')
      return { success: false, refusal: 'check_failed', reason: 'Suppression check failed; send blocked' }
    }
    if (suppressed) {
      await recordSkippedEvent(supabase, params, 'email_suppressed')
      return { success: false, refusal: 'suppressed', reason: 'Recipient email address is suppressed' }
    }
  }

  // 4. User Preferences Check
  //
  // Strict read: a failed read must not stand in as the defaults, which would mail a
  // learner who opted out (CQ-03). A missing row still resolves to the defaults.
  const allowBypass = globalPriorityMatrix.evaluatePreferenceBypass(priorityLevel)
  let resolvedPrefs: UserNotificationPreferences | undefined = params.preloadedPreferences
  if (!allowBypass && !isCritical) {
    let userPrefs = params.preloadedPreferences
    if (!userPrefs) {
      try {
        userPrefs = await getResolvedUserNotificationPreferences(supabase, params.userId, { strict: true })
      } catch {
        await recordSkippedEvent(supabase, params, 'preferences_read_failed')
        return { success: false, refusal: 'check_failed', reason: 'Notification preferences read failed; send blocked' }
      }
    }
    resolvedPrefs = userPrefs
    const isAllowed = isChannelEnabledByPreferences(userPrefs, params.category, params.channel)
    if (!isAllowed) {
      await recordSkippedEvent(supabase, params, `user_preference_disabled:${params.category}`)
      return { success: false, refusal: 'opted_out', reason: `User disabled '${params.category}' notifications for channel '${params.channel}'` }
    }
  }

  // 4b. Unsubscribe token (L1)
  //
  // The footer link and the RFC 8058 List-Unsubscribe one-click header both need the
  // recipient's own `unsubscribe_token`, and callers almost never passed it, so most
  // optional mail fell back to the settings page (which needs a sign-in). The
  // preferences row is usually already loaded above (or preloaded by the batch
  // caller); otherwise it is a best-effort read, and a missing token only means the
  // settings-page fallback.
  let templateVariables = params.templateVariables
  if (!isCritical && params.channel === 'email' && typeof templateVariables.unsubscribeToken !== 'string') {
    if (!resolvedPrefs) {
      resolvedPrefs = await getResolvedUserNotificationPreferences(supabase, params.userId).catch(() => undefined)
    }
    const token = resolvedPrefs?.unsubscribeToken
    if (typeof token === 'string' && token.trim()) {
      templateVariables = { ...templateVariables, unsubscribeToken: token.trim() }
    }
  }

  // 4. Idempotency / Duplicate Prevention Check
  //
  // With an `idempotencyKey` the insert below carries it and the unique index decides
  // the race, so no pre-read is needed (or wanted — a pre-read is exactly the part
  // that could not be made concurrency-safe).
  if (params.idempotencyKey) {
    // Intentionally no SELECT here. Fall through to the insert.
  } else if (params.broadcastId) {
    // `.limit(1)` keeps `.maybeSingle()` from erroring once two rows exist; without it
    // the error was discarded and every later attempt inserted another copy (CQ-04).
    try {
      const { data: existingBroadcast, error: broadcastReadError } = await supabase
        .from('email_queue')
        .select('id')
        .eq('broadcast_id', params.broadcastId)
        .eq('user_id', params.userId)
        .limit(1)
        .maybeSingle()

      if (broadcastReadError) {
        log.warn('queue.dedupe_read_failed', { branch: 'broadcast', reason: broadcastReadError.message })
      } else if (existingBroadcast?.id) {
        await recordSkippedEvent(supabase, params, 'duplicate_broadcast_user')
        return { success: false, refusal: 'duplicate', duplicate: true, reason: 'Duplicate notification for broadcast already queued or delivered', queueId: existingBroadcast.id }
      }
    } catch (err) {
      // Fall through to insert
      log.warnException('queue.dedupe_read_failed', err, { branch: 'broadcast' })
    }
  } else if (params.eventId) {
    // `email_queue.event_id` is a uuid column and only a UUID event id is ever stored
    // (see the insert below), so the event id can only narrow the match when it is one.
    // Other ids keep the (user, template, event type) match. Either way `.limit(1)`
    // stops `.maybeSingle()` erroring on two or more rows and falling through to a
    // duplicate insert (CQ-04).
    const storedEventId = toStoredEventId(params.eventId)
    try {
      let existingQuery = supabase
        .from('email_queue')
        .select('id')
        .eq('user_id', params.userId)
        .eq('template_key', params.templateKey)
        .eq('event_type', params.eventType)
      if (storedEventId) {
        existingQuery = existingQuery.eq('event_id', storedEventId)
      }
      const { data: existing, error: eventReadError } = await existingQuery
        .in('status', ['pending', 'processing', 'delivered'])
        .limit(1)
        .maybeSingle()

      if (eventReadError) {
        log.warn('queue.dedupe_read_failed', { branch: 'event', reason: eventReadError.message })
      } else if (existing?.id) {
        await recordSkippedEvent(supabase, params, 'duplicate_event_id')
        return { success: false, refusal: 'duplicate', duplicate: true, reason: 'Duplicate notification event already queued or delivered', queueId: existing.id }
      }
    } catch (err) {
      // Fall through to insert if table query has temporary glitch
      log.warnException('queue.dedupe_read_failed', err, { branch: 'event' })
    }
  }

  // 5. Insert into Supabase email_queue Table
  const now = new Date().toISOString()
  try {
    const { data: inserted, error } = await supabase
      .from('email_queue')
      .insert({
        user_id: params.userId,
        to_email: params.toEmail,
        to_name: params.toName || null,
        template_key: params.templateKey,
        template_variables: (templateVariables as unknown as import('@/lib/supabase').Json),
        event_id: toStoredEventId(params.eventId),
        event_type: params.eventType,
        // The learner site sends by this number, so regular email needs the same one here.
        priority: regularPriority(params.templateKey, params.broadcastId) ?? priorityDef.numericValue,
        status: 'pending',
        attempt_count: 0,
        max_attempts: priorityDef.maxRetries,
        scheduled_at: now,
        created_at: now,
        updated_at: now,
        broadcast_id: params.broadcastId || null,
        idempotency_key: params.idempotencyKey || null,
      })
      .select('id')
      .single()

    const rawInserted = inserted as { id: string } | null
    if (error || !rawInserted) {
      if (error?.code === '23505' || error?.message?.includes('duplicate') || error?.message?.includes('unique')) {
        await recordSkippedEvent(supabase, params, 'duplicate_db_constraint')
        return { success: false, refusal: 'duplicate', duplicate: true, reason: 'Duplicate notification prevented by database unique constraint' }
      }
      return { success: false, refusal: 'insert_failed', reason: `Failed to insert queue record: ${error?.message || 'Unknown error'}` }
    }

    // Best effort: the learner site also runs the queue on its own every few minutes, urgent
    // rows first. triggerLearnerCron never rejects.
    const isUrgent = priorityLevel === 'high' || priorityLevel === 'critical'
    if (isUrgent && !params.skipQueueRun && process.env.NODE_ENV !== 'test') {
      void triggerLearnerCron('process-email-queue')
    }

    return {
      success: true,
      queueId: rawInserted.id,
    }
  } catch (err) {
    return { success: false, refusal: 'insert_failed', reason: `Database insert exception: ${err instanceof Error ? err.message : 'Unknown'}` }
  }
}

/**
 * Logs an auditable skipped event to notification_events for admin diagnostics.
 */
async function recordSkippedEvent(
  supabase: ReturnType<typeof createServiceRoleClient>,
  params: EnqueueNotificationParams,
  skippedReason: string
): Promise<void> {
  try {
    await supabase.from('notification_events').insert({
      event_type: params.eventType,
      user_id: params.userId,
      // Same exposure as the dead-letter path: this payload spreads template
      // variables, and `toEmail` is stored in full. Redact the variables and mask the
      // recipient — the domain is the part with diagnostic value.
      payload: (sanitizeStructuredPayload({
        templateKey: params.templateKey,
        toEmail: maskEmailAddress(params.toEmail),
        ...params.templateVariables,
      }) as unknown as import('@/lib/supabase').Json),
      channels_notified: [],
      skipped_reason: skippedReason,
      created_at: new Date().toISOString(),
    })
  } catch {
    // Non-fatal logging helper
  }
}
