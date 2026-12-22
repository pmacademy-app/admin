/**
 * Phase 6 — Communications Workspace data service.
 *
 * Server-side aggregation for the Communications workspace: email history,
 * volume series, template metadata, contact messages, notification events and
 * the overview KPIs/attention rows. Follows the Phase 2–5 service pattern
 * (defensive try/catch with empty fallbacks so the UI degrades gracefully).
 */

import { createServiceRoleClient } from '@/lib/supabase'
import { EMAIL_TEMPLATE_MAP, renderEmailTemplate } from '@/emails'
import { AUTOMATION_METADATA, EmailAutomationsService } from '@/lib/notifications/automations/service'
import { DEFAULT_LIFECYCLE_HOLDOUT_PERCENT } from '@/lib/notifications/lifecycle/holdout'
import type { AdminAttentionItem } from './types'
import { fetchAllRows } from '@/lib/db/pagination'
import { formatDateKey } from './format'
import { buildAttentionItems, FAILED_EMAIL_STATUSES, loadOpsSignals } from './ops-signals'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { cacheWithMaxAge } from './bounded-cache'
import { buildIlikeOrFilter } from './search-filter'
import {
  computeNudgeReadout,
  emptyNudgeReadout,
  NUDGE_READOUT_EVENT_TYPES,
  type AdminNudgeReadout,
  type FellowRequestRow,
  type NudgeEventRow,
} from './nudge-readout'
import type { ProofNudgeKey } from '@/lib/growth/proof-nudges'
import { canBroadcastTemplate, notSendableReason, requirementsOf, type PublishedVersion } from './template-gate'
import {
  TEMPLATE_SAMPLE_VARIABLES,
  TEMPLATE_VARIABLE_CATALOG,
  type AdminTemplateVariable,
} from './template-variables'

/* ─── Types ─────────────────────────────────────────────────────────────── */

export interface AdminEmailHistoryItem {
  id: string
  toEmail: string
  toName: string | null
  templateKey: string
  status: string
  createdAt: string
  updatedAt: string
  attemptCount: number
  maxAttempts: number
  errorMessage: string | null
  /** Why the email was left out, as the queue stored it. */
  skippedReason: string | null
}

export interface AdminEmailHistoryResult {
  items: AdminEmailHistoryItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface AdminEmailVolumePoint {
  label: string
  date: string
  sent: number
  delivered: number
  failed: number
}

/** Email queue numbers. The 24 hour numbers and the all-time totals are kept apart on purpose. */
export interface AdminEmailQueueMetrics {
  pending: number
  retrying: number
  processing: number
  /** Still waiting 30 minutes or more after they were due. */
  overdue: number
  delivered24h: number
  /** Status `failed` or `dead_letter`, by the time of the failure. */
  failed24h: number
  oldestPendingCreatedAt: string | null
  allTime: { total: number; delivered: number; failed: number; deadLetter: number; suppressed: number; skipped: number }
}

export interface AdminTemplateListItem {
  key: string
  name: string
  category: string
  trigger: string
  isCritical: boolean
  isDeferred?: boolean
  subjectLine: string
  /** True for admin-created HTML email templates that exist only in the database (no static component). */
  isCustom?: boolean
  /** False when the learner site would drop this email. `notSendableReason` says why. */
  sendable: boolean
  notSendableReason?: string
  /** False as well when the template needs values a broadcast cannot fill in for each person. */
  canBroadcast: boolean
  /** Values that must be there before the email can be sent. */
  requiredVariables: string[]
  /** Switched off under Automations. Null when the settings could not be read. */
  isPaused: boolean | null
  /** When the text learners get was last changed. Null while they get the built-in one. */
  liveUpdatedAt: string | null
}

export interface AdminTemplateDetail {
  key: string
  name: string
  category: string
  trigger: string
  isCritical: boolean
  isDeferred?: boolean
  isPaused?: boolean
  subjectLine: string
  variables: AdminTemplateVariable[]
  bodyHtml: string
  bodyText: string
  currentVersion?: number
  versionStatus?: 'draft' | 'published'
  hasCustomVersion?: boolean
  sendable: boolean
  notSendableReason?: string
  /** True for admin-created HTML email templates that exist only in the database (no static component). */
  isCustom?: boolean
}

export interface AdminNotificationEventItem {
  id: string
  eventType: string
  userId: string | null
  channelsNotified: string[]
  skippedReason: string | null
  createdAt: string
  payload: Record<string, unknown>
}

/** Per-sequence operational counts for a Phase 1 lifecycle reactivation automation. */
export interface AdminLifecycleSequenceMetric {
  key: string
  name: string
  /** Treatment sends that entered the email queue (any status) for this sequence. */
  treated: number
  /** Delivered treatment sends. */
  delivered: number
  /** Failed + dead-lettered treatment sends. */
  failed: number
  /** Recorded holdout assignments (notification_events, reason `lifecycle_holdout:<key>`). */
  holdout: number
}

export interface AdminLifecycleMetrics {
  /** Configured holdout share (read-only; code-controlled, not editable from Admin). */
  holdoutPercent: number
  sequences: AdminLifecycleSequenceMetric[]
  /** True when the counts could not be read. `sequences` is empty then, not zero. */
  sequencesFailed: boolean
  /**
   * Proof-nudge readout (treated vs holdout, distinct users). portfolio_ready's outcome is
   * "currently public" (not time-bound); fellow_eligible's is a request within 14 days.
   */
  nudges: AdminNudgeReadout[]
  /**
   * Both nudges have ≥ NUDGE_RETIRE_MIN_TREATED treated users and positive lift, i.e.
   * the manual campaign scripts are ready to retire. The holdout stays either way.
   */
  retireReady: boolean
  /**
   * True when the nudge readout failed to load and `nudges` / `retireReady` are the zeroed
   * fallback, so the UI must not present them as real data.
   */
  nudgesFailed: boolean
}

export interface AdminCommunicationsOverview {
  /** Global non-critical email pause state (safety signal shown on the overview). */
  globalPause: boolean
  kpis: {
    emailsSent: number
    pending: number
    failed: number
    newContactMessages: number
    pendingTestimonials: number
  }
  attention: AdminAttentionItem[]
  recentActivity: Array<{
    id: string
    type: 'email' | 'contact' | 'notification'
    title: string
    detail: string
    timestamp: string
    href: string
  }>
}

/* ─── Template metadata helpers ─────────────────────────────────────────── */
// TEMPLATE_SAMPLE_VARIABLES / TEMPLATE_VARIABLE_CATALOG / AdminTemplateVariable
// live in ./template-variables (isomorphic — no server-only imports) so the
// client-side template editor can share the exact same catalog instead of
// keeping its own copy. Re-exported here for existing importers.
export {
  TEMPLATE_SAMPLE_VARIABLES,
  TEMPLATE_VARIABLE_CATALOG,
  type AdminTemplateVariable,
} from './template-variables'

/** Human label for a template key when no automation metadata exists. */
function templateDisplayName(key: string): string {
  const parts = key.split('.')
  const last = parts[parts.length - 1] || key
  return last
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

const sendableFlags = (key: string) => {
  const reason = notSendableReason(key)
  return reason ? { sendable: false, notSendableReason: reason } : { sendable: true }
}

/** Throws on a failed read, so a missing template never hides a database problem. */
function readOrThrow<T>({ data, error }: { data: T; error: { message: string } | null }, what: string): T {
  if (error) throw new Error(`${what} could not be read: ${error.message}`)
  return data
}

/* ─── Service ───────────────────────────────────────────────────────────── */

export class CommunicationsService {
  /**
   * Paginated email history from `email_queue` with optional status + search.
   */
  public static async getEmailHistory(params: {
    status?: string
    search?: string
    page?: number
    pageSize?: number
  }): Promise<AdminEmailHistoryResult> {
    const supabase = createServiceRoleClient()
    const page = Math.max(1, Number(params.page) || 1)
    const pageSize = Math.min(100, Math.max(5, Number(params.pageSize) || 25))
    const status = params.status && params.status !== 'all' ? params.status : null
    const search = params.search?.trim() || null

    let query = supabase.from('email_queue').select(
      'id, to_email, to_name, template_key, status, created_at, updated_at, attempt_count, max_attempts, error_message, skipped_reason',
      { count: 'exact' }
    )
    if (status) query = query.eq('status', status)
    if (search) {
      query = query.or(buildIlikeOrFilter(['to_email', 'template_key'], search))
    }
    query = query.order('created_at', { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1)

    const { data, count, error } = await query
    if (error) throw new Error(`Failed to fetch email queue history: ${error.message}`)

    const rows = (data || []) as unknown as Array<{
      id: string
      to_email: string
      to_name: string | null
      template_key: string
      status: string
      created_at: string
      updated_at: string
      attempt_count: number
      max_attempts: number
      error_message: string | null
      skipped_reason: string | null
    }>

    const total = count || 0
    return {
      items: rows.map((r) => ({
        id: r.id,
        toEmail: r.to_email,
        toName: r.to_name,
        templateKey: r.template_key,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        attemptCount: r.attempt_count,
        maxAttempts: r.max_attempts,
        errorMessage: r.error_message,
        skippedReason: r.skipped_reason,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  /** Throws when a number could not be read, so a missing number never shows as zero. */
  public static async getQueueMetrics(): Promise<AdminEmailQueueMetrics> {
    const supabase = createServiceRoleClient()
    const countOf = async (status?: string): Promise<number> => {
      const query = supabase.from('email_queue').select('id', { count: 'exact', head: true })
      const { count, error } = await (status ? query.eq('status', status) : query)
      if (error || count === null) throw new Error(`The email queue could not be counted: ${error?.message ?? 'no count'}`)
      return count
    }
    const [signals, oldest, total, delivered, failed, deadLetter, suppressed, skipped] = await Promise.all([
      loadOpsSignals(),
      supabase
        .from('email_queue')
        .select('created_at')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle(),
      countOf(),
      countOf('delivered'),
      countOf('failed'),
      countOf('dead_letter'),
      countOf('suppressed'),
      countOf('skipped'),
    ])
    if (oldest.error) throw new Error(`The email queue could not be read: ${oldest.error.message}`)
    if (!signals.email || !signals.queue) throw new Error('The email numbers of the last 24 hours could not be read.')
    return {
      ...signals.queue,
      ...signals.email,
      oldestPendingCreatedAt: oldest.data?.created_at ?? null,
      allTime: { total, delivered, failed, deadLetter, suppressed, skipped },
    }
  }

  /** Daily email volume for the last `days` days: everything queued, delivered and failed. */
  public static async getEmailVolumeSeries(days = 14): Promise<AdminEmailVolumePoint[]> {
    const supabase = createServiceRoleClient()
    const start = new Date()
    start.setUTCHours(0, 0, 0, 0)
    start.setUTCDate(start.getUTCDate() - (days - 1))

    const rows = await fetchAllRows<{ status: string; created_at: string }>((from, to) =>
      supabase
        .from('email_queue')
        .select('status, created_at')
        .gte('created_at', start.toISOString())
        .order('id')
        .range(from, to)
    )

    const buckets = new Map<string, { sent: number; delivered: number; failed: number }>()
    for (let i = 0; i < days; i++) {
      const d = new Date(start)
      d.setUTCDate(start.getUTCDate() + i)
      const key = d.toISOString().slice(0, 10)
      buckets.set(key, { sent: 0, delivered: 0, failed: 0 })
    }

    for (const row of rows) {
      const key = String(row.created_at).slice(0, 10)
      const bucket = buckets.get(key)
      if (!bucket) continue
      bucket.sent += 1
      if (row.status === 'delivered') bucket.delivered += 1
      if (FAILED_EMAIL_STATUSES.some((status) => status === row.status)) bucket.failed += 1
    }

    return Array.from(buckets.entries()).map(([date, v]) => ({
      label: formatDateKey(date, 'short'),
      date,
      sent: v.sent,
      delivered: v.delivered,
      failed: v.failed,
    }))
  }

  /**
   * The built-in templates, plus the HTML templates that exist only in the database. Newest
   * database templates come first.
   */
  public static async getTemplateList(): Promise<AdminTemplateListItem[]> {
    const supabase = createServiceRoleClient()
    const [stored, versions, published, automations] = await Promise.all([
      fetchAllRows<{ id: string; template_key: string; category: string | null }>((from, to) =>
        supabase
          .from('notification_templates')
          .select('id, template_key, category')
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to)
      ),
      fetchAllRows<{ template_id: string | null; subject_line: string }>((from, to) =>
        supabase
          .from('notification_template_versions')
          .select('template_id, subject_line')
          .order('version', { ascending: false })
          .order('id')
          .range(from, to)
      ),
      fetchAllRows<PublishedVersion & { template_id: string | null; updated_at: string }>((from, to) =>
        supabase
          .from('notification_template_versions')
          .select('template_id, subject_line, body_html, body_text, updated_at')
          .eq('status', 'published')
          .order('version', { ascending: false })
          .order('id')
          .range(from, to)
      ),
      // Only the paused marks depend on the settings, so the list still opens without them.
      EmailAutomationsService.getAutomations().catch(() => null),
    ])

    const storedByKey = new Map(stored.map((row) => [row.template_key, row]))
    const enabledByKey = new Map(automations?.map((item) => [item.key as string, item.enabled]))
    const automationByKey = new Map(AUTOMATION_METADATA.map((item) => [item.key as string, item]))
    const flagsOf = (key: string) => {
      const row = storedByKey.get(key)
      const live = published.find((version) => version.template_id === row?.id) ?? null
      const requirements = requirementsOf(key, live) ?? { required: [], optional: [] }
      return {
        ...sendableFlags(key),
        canBroadcast: canBroadcastTemplate(key, requirements),
        requiredVariables: requirements.required,
        isPaused: automations ? enabledByKey.get(key) === false : null,
        liveUpdatedAt: live?.updated_at ?? null,
      }
    }

    const builtIn = Object.entries(EMAIL_TEMPLATE_MAP).map(([key, entry]): AdminTemplateListItem => {
      const meta = automationByKey.get(key)
      return {
        key,
        name: meta?.name || templateDisplayName(key),
        category: meta?.category || 'System',
        trigger: meta?.description || 'Manual / Hook',
        isCritical: Boolean(meta?.isCritical),
        isDeferred: meta?.isDeferred,
        subjectLine: entry.subjectLine,
        isCustom: false,
        ...flagsOf(key),
      }
    })
    const custom = stored
      .filter((row) => !(row.template_key in EMAIL_TEMPLATE_MAP))
      .map((row): AdminTemplateListItem => ({
        key: row.template_key,
        name: templateDisplayName(row.template_key),
        category: row.category || 'Custom',
        trigger: 'Created in this console',
        isCritical: false,
        isDeferred: false,
        subjectLine: versions.find((version) => version.template_id === row.id)?.subject_line || '',
        isCustom: true,
        ...flagsOf(row.template_key),
      }))
    return [...custom, ...builtIn]
  }

  /**
   * One template for the editor: its newest version, or the built-in text when nobody edited it.
   * Null when there is no such template. Throws on a failed read.
   */
  public static async getTemplateDetail(templateKey: string): Promise<AdminTemplateDetail | null> {
    const entry = EMAIL_TEMPLATE_MAP[templateKey]
    const supabase = createServiceRoleClient()
    const stored = readOrThrow(
      await supabase.from('notification_templates').select('id, category').eq('template_key', templateKey).maybeSingle(),
      'The template'
    )
    if (!entry && !stored) return null
    const version = stored
      ? readOrThrow(
          await supabase
            .from('notification_template_versions')
            .select('version, subject_line, body_html, body_text, status')
            .eq('template_id', stored.id)
            .order('version', { ascending: false })
            .limit(1)
            .maybeSingle(),
          'The template version'
        )
      : null
    const meta = AUTOMATION_METADATA.find((item) => item.key === templateKey)
    const isPaused = meta ? !(await EmailAutomationsService.isAutomationEnabled(meta.key)) : version?.status === 'paused'
    const builtIn = entry ? await CommunicationsService.renderBuiltIn(templateKey) : null

    return {
      key: templateKey,
      name: meta?.name || templateDisplayName(templateKey),
      category: meta?.category || (entry ? 'System' : stored?.category || 'Custom'),
      trigger: meta?.description || (entry ? 'Manual / Hook' : 'Created in this console'),
      isCritical: Boolean(meta?.isCritical),
      isDeferred: meta?.isDeferred,
      isPaused,
      subjectLine: version?.subject_line || entry?.subjectLine || '',
      variables: TEMPLATE_VARIABLE_CATALOG,
      bodyHtml: version?.body_html || builtIn?.html || '',
      bodyText: version?.body_text || builtIn?.text || '',
      currentVersion: version?.version || 1,
      versionStatus: version?.status === 'draft' ? 'draft' : 'published',
      hasCustomVersion: Boolean(version),
      isCustom: !entry,
      ...sendableFlags(templateKey),
    }
  }

  /** The built-in text with sample data. Null when it does not render, so the editor still opens. */
  private static async renderBuiltIn(templateKey: string): Promise<{ html: string; text: string } | null> {
    try {
      return await renderEmailTemplate(templateKey, TEMPLATE_SAMPLE_VARIABLES)
    } catch (err) {
      console.warn('[CommunicationsService] Template does not render:', { templateKey, err })
      return null
    }
  }

  /**
   * Contact messages (bounded, newest first) for the inbox.
   */
  public static async getContactMessages(limit = 100) {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('contact_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) throw new Error(`Failed to fetch contact messages: ${error.message}`)
    return (data || []) as unknown as Array<Record<string, unknown>>
  }

  /**
   * Recent notification events for the Notifications tab.
   */
  public static async getNotificationEvents(limit = 50): Promise<AdminNotificationEventItem[]> {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('notification_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) throw new Error(`Failed to fetch notification events: ${error.message}`)
    return ((data || []) as unknown as Array<Record<string, unknown>>).map((e) => ({
      id: String(e.id),
      eventType: String(e.event_type || 'unknown'),
      userId: e.user_id ? String(e.user_id) : null,
      channelsNotified: Array.isArray(e.channels_notified) ? (e.channels_notified as string[]) : [],
      skippedReason: e.skipped_reason ? String(e.skipped_reason) : null,
      createdAt: String(e.created_at || new Date().toISOString()),
      payload: (e.payload && typeof e.payload === 'object' ? e.payload : {}) as Record<string, unknown>,
    }))
  }

  /**
   * Read-only operational metrics for the Phase 1 lifecycle reactivation sequences.
   *
   * Every number is derived directly from existing production data — no analytics
   * are invented:
   *   - treated / delivered / failed come from `email_queue` filtered by the
   *     sequence's `template_key` (treatment sends that entered the queue).
   *   - holdout comes from the `notification_events` rows the lifecycle cron writes
   *     with `skipped_reason = 'lifecycle_holdout:<key>'`.
   *
   * The `holdoutPercent` is the code-controlled constant, surfaced read-only so an
   * admin can see the experiment design without being able to alter it here.
   *
   * It also carries the proof-nudge readout (see `nudge-readout.ts`): sent / held out /
   * reminded per nudge, treated vs holdout outcome rates and lift, cached 120s under the
   * `admin-automations` tag.
   */
  public static async getLifecycleMetrics(): Promise<AdminLifecycleMetrics> {
    const supabase = createServiceRoleClient()
    const sequencesMeta = AUTOMATION_METADATA.filter((a) => a.key.startsWith('lifecycle.'))
    const nudgeNames: Partial<Record<ProofNudgeKey, string>> = {}
    for (const meta of AUTOMATION_METADATA) {
      if (meta.key.startsWith('nudge.')) nudgeNames[meta.key as ProofNudgeKey] = meta.name
    }

    // The nudge readout is loaded and cached on its own so a failure there (or a cold cache)
    // never blanks the lifecycle sequence counts. It never throws: a failure degrades to the
    // zeroed readout with `nudgesFailed: true` (and is not cached, since the cached fn rejects).
    // cacheWithMaxAge waits for the recompute of a stale entry, so that failure shows too.
    const nudgeReadoutPromise = (async () => {
      try {
        const readout = await cacheWithMaxAge(
          async () => {
            const db = createServiceRoleClient()
            // Bounded: only the nudge rows (two initial + two reminder event types).
            const events = await fetchAllRows<NudgeEventRow>((from, to) =>
              db
                .from('notification_events')
                .select('user_id, event_type, skipped_reason, created_at')
                .in('event_type', NUDGE_READOUT_EVENT_TYPES)
                .order('id', { ascending: true })
                .range(from, to)
            )

            const usersFor = (key: ProofNudgeKey) => [
              ...new Set(events.filter((e) => e.event_type === key).map((e) => e.user_id)),
            ]
            const chunks = (ids: string[]) => {
              const out: string[][] = []
              for (let i = 0; i < ids.length; i += 200) out.push(ids.slice(i, i + 200))
              return out
            }

            // Outcome rows only for the nudged users, in batched `in` lookups.
            const [publicRows, fellowRequests] = await Promise.all([
              Promise.all(
                chunks(usersFor('nudge.portfolio_ready')).map((ids) =>
                  fetchAllRows<{ id: string }>((from, to) =>
                    db
                      .from('users')
                      .select('id')
                      .in('id', ids)
                      .eq('is_portfolio_public', true)
                      .order('id', { ascending: true })
                      .range(from, to)
                  )
                )
              ).then((pages) => pages.flat()),
              Promise.all(
                chunks(usersFor('nudge.fellow_eligible')).map((ids) =>
                  fetchAllRows<FellowRequestRow>((from, to) =>
                    db
                      .from('fellow_requests')
                      .select('user_id, requested_at')
                      .in('user_id', ids)
                      .order('id', { ascending: true })
                      .range(from, to)
                  )
                )
              ).then((pages) => pages.flat()),
            ])

            return computeNudgeReadout({
              events,
              publicUserIds: publicRows.map((r) => r.id),
              fellowRequests,
              names: nudgeNames,
            })
          },
          ['admin-nudge-readout'],
          { revalidate: 120, tags: [ADMIN_CACHE_TAGS.automations] }
        )()
        return { ...readout, nudgesFailed: false }
      } catch (err) {
        console.warn('[CommunicationsService] nudge readout failed:', err)
        return { ...emptyNudgeReadout(nudgeNames), nudgesFailed: true }
      }
    })()

    const count = async (query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
      const { count: total, error } = await query
      if (error || total === null) throw new Error(error?.message ?? 'no count returned')
      return total
    }
    const emails = (key: string) =>
      supabase.from('email_queue').select('id', { count: 'exact', head: true }).eq('template_key', key)
    const sequencesPromise = Promise.all(
      sequencesMeta.map(async ({ key, name }): Promise<AdminLifecycleSequenceMetric> => {
        const [treated, delivered, failed, holdout] = await Promise.all([
          count(emails(key)),
          count(emails(key).eq('status', 'delivered')),
          count(emails(key).in('status', [...FAILED_EMAIL_STATUSES])),
          count(
            supabase
              .from('notification_events')
              .select('id', { count: 'exact', head: true })
              .eq('skipped_reason', `lifecycle_holdout:${key}`)
          ),
        ])
        return { key, name, treated, delivered, failed, holdout }
      })
    ).catch((err) => {
      console.warn('[CommunicationsService] lifecycle counts failed:', err)
      return null
    })

    const [sequences, readout] = await Promise.all([sequencesPromise, nudgeReadoutPromise])
    return {
      holdoutPercent: DEFAULT_LIFECYCLE_HOLDOUT_PERCENT,
      sequences: sequences ?? [],
      sequencesFailed: sequences === null,
      ...readout,
    }
  }

  /**
   * Overview KPIs + attention rows + recent communication activity.
   */
  public static async getCommunicationsOverview(): Promise<AdminCommunicationsOverview> {
    const supabase = createServiceRoleClient()
    const [totalEmails, signals, recentEmails, recentContact, recentEvents, globalPause] =
      await Promise.all([
        // Full ledger count: "Emails sent" covers every status (pending,
        // processing, retrying, delivered, failed, dead_letter, suppressed,
        // skipped) so the KPI is not an undercount.
        supabase.from('email_queue').select('id', { count: 'exact', head: true }),
        loadOpsSignals(),
        supabase
          .from('email_queue')
          .select('id, to_email, template_key, status, created_at')
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('contact_messages')
          .select('id, name, subject, status, created_at')
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('notification_events')
          .select('id, event_type, skipped_reason, created_at')
          .order('created_at', { ascending: false })
          .limit(6),
        // Global non-critical email pause: surfaced as a safety signal on the overview.
        EmailAutomationsService.isGlobalPauseActive(),
      ])

    const queryError = [totalEmails, recentEmails, recentContact, recentEvents].find((r) => r.error)?.error
    if (queryError) throw new Error(`Failed to load communications overview: ${queryError.message}`)
    const { failedEmails, contactMessages, pendingTestimonials } = signals.attention
    if (!signals.queue || failedEmails === null || contactMessages === null || pendingTestimonials === null) {
      throw new Error('Failed to load communications overview: some counts could not be read')
    }

    const attention = buildAttentionItems(signals, ['failedEmails', 'contactMessages', 'pendingTestimonials', 'newFeedback'])

    const recentActivity: AdminCommunicationsOverview['recentActivity'] = []
    for (const row of (recentEmails.data || []) as unknown as Array<Record<string, unknown>>) {
      recentActivity.push({
        id: `email-${String(row.id)}`,
        type: 'email',
        title: String(row.template_key || 'Email'),
        detail: `To ${String(row.to_email || '')} · ${String(row.status || '')}`,
        timestamp: String(row.created_at || ''),
        href: '/admin/communications?tab=email',
      })
    }
    for (const row of (recentContact.data || []) as unknown as Array<Record<string, unknown>>) {
      recentActivity.push({
        id: `contact-${String(row.id)}`,
        type: 'contact',
        title: String(row.subject || 'Contact message'),
        detail: `From ${String(row.name || 'Anonymous')} · ${String(row.status || '')}`,
        timestamp: String(row.created_at || ''),
        href: '/admin/communications?tab=contact',
      })
    }
    for (const row of (recentEvents.data || []) as unknown as Array<Record<string, unknown>>) {
      recentActivity.push({
        id: `event-${String(row.id)}`,
        type: 'notification',
        title: String(row.event_type || 'Notification event'),
        detail: row.skipped_reason ? `Skipped · ${String(row.skipped_reason)}` : 'Processed',
        timestamp: String(row.created_at || ''),
        href: '/admin/communications?tab=notifications',
      })
    }
    recentActivity.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))

    return {
      globalPause: Boolean(globalPause),
      kpis: {
        emailsSent: totalEmails.count || 0,
        pending: signals.queue.pending + signals.queue.retrying,
        failed: failedEmails,
        newContactMessages: contactMessages,
        pendingTestimonials,
      },
      attention,
      recentActivity: recentActivity.slice(0, 12),
    }
  }
}