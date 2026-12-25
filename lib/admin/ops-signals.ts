import { createServiceRoleClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/db/pagination'
import { cacheWithMaxAge } from './bounded-cache'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { healthAlerts, type HealthAlert, type HealthAlertKey, type HealthNumbers } from '@/lib/growth/health-alerts'
import { sendsLeftOn, type QuotaRow } from './email-budget'
import { CRON_HEARTBEAT_PREFIX, resolveCronHealth, type CronJobHealth, type HeartbeatRow } from './cron-jobs'
import { formatNumber, pluralize } from './format'
import { readIgnoredFingerprints } from './monitoring-ignore-service'
import type { AdminAttentionItem, AdminSystemStatus } from './types'

/**
 * One definition of "needs attention" and "healthy" for the whole console.
 *
 * The sidebar badges, the header, the dashboard, the communications overview and the System
 * page each used to count these on their own, so they disagreed: 455 system alerts beside
 * "System online", a queue that was degraded on one page and healthy on another, 13 failed
 * emails here and 17 there. Every one of those surfaces now reads this module.
 *
 * The rules:
 * - Failed email: status `failed` or `dead_letter`. Counted over a stated window, never all time.
 * - Alert: a distinct error fingerprint with a `new` row, severity error or critical, seen in
 *   the last 7 days and not on the ignore list. Ten rows of one error are one alert.
 * - Queue: degraded only when something is overdue, not whenever it has work in it.
 * - Email: degraded when 5 or more sends failed in the last 24 hours, or 2 or more and over 10%.
 * - Scheduler: judged from every job's heartbeat (see cron-jobs.ts).
 *
 * Growth and email alerts (lib/growth/health-alerts.ts) are conditions, not waiting items: they
 * join the attention lists without a count and stay out of the badges. Their numbers are read
 * as the owner's daily summary on the learner site reads them.
 *
 * A read that fails is reported as `null`, never as zero.
 */

export const FAILED_EMAIL_STATUSES = ['failed', 'dead_letter'] as const
export const ALERT_SEVERITIES = ['error', 'critical'] as const
/** Window for failed emails and alerts in the attention lists. */
export const ATTENTION_WINDOW_DAYS = 7
/** An email still waiting this long after it was due means the queue is not being worked. */
export const QUEUE_OVERDUE_MINUTES = 30

const FAILED_SENDS_LIMIT = 5
const FAILED_RATE_LIMIT = 0.1

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

export type AttentionKey =
  | 'contactMessages'
  | 'failedEmails'
  | 'pendingCapstones'
  | 'pendingTestimonials'
  | 'newFeedback'
  | 'fellowRequests'
  | 'newBuilders'
  | 'systemAlerts'

export type AttentionCounts = Record<AttentionKey, number | null>

export interface OpsSignals {
  checkedAt: string
  /** False when the database could not be reached at all. */
  databaseReachable: boolean
  databaseLatencyMs: number | null
  attention: AttentionCounts
  alerts: HealthAlert[]
  email: { failed24h: number; delivered24h: number } | null
  queue: { pending: number; retrying: number; processing: number; overdue: number } | null
  /** In-app notification events in the last 24 hours. */
  notificationEvents24h: number | null
  cronJobs: CronJobHealth[] | null
  /** False when the builder tables have not been created in this database. */
  buildersAvailable: boolean
  /** True when at least one read failed; the affected values are null. */
  partial: boolean
}

export type HealthStatus = AdminSystemStatus

export interface HealthResult {
  status: HealthStatus
  summary: string
}

type ServiceClient = ReturnType<typeof createServiceRoleClient>
type QueryError = { message?: string; code?: string } | null
type CountResult = { count: number | null; error: QueryError }
type QuotaClient = {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: string[]) => PromiseLike<{ data: QuotaRow[] | null; error: QueryError }>
    }
  }
}
type UntypedTable = {
  select: (columns: string, options: { count: 'exact' }) => {
    eq: (column: string, value: string) => { limit: (rows: number) => PromiseLike<CountResult> }
  }
}

const EMPTY_ATTENTION: AttentionCounts = {
  contactMessages: null,
  failedEmails: null,
  pendingCapstones: null,
  pendingTestimonials: null,
  newFeedback: null,
  fellowRequests: null,
  newBuilders: null,
  systemAlerts: null,
}

export const UNREACHABLE_SIGNALS = (checkedAt: string): OpsSignals => ({
  checkedAt,
  databaseReachable: false,
  databaseLatencyMs: null,
  attention: { ...EMPTY_ATTENTION },
  alerts: [],
  email: null,
  queue: null,
  notificationEvents24h: null,
  cronJobs: null,
  buildersAvailable: true,
  partial: true,
})

/** True for "this table does not exist", from Postgres (42P01) or PostgREST (PGRST205). */
export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message ?? '')
  )
}

/** Carries what was read, so one failed count does not blank the rest and is never cached. */
class PartialSignalsError extends Error {
  constructor(readonly signals: OpsSignals) {
    super('One or more operations signals could not be read')
  }
}

/** Runs one read. Returns null on failure and records that the batch is partial. */
async function attempt<T>(failures: string[], label: string, read: () => PromiseLike<T>): Promise<T | null> {
  try {
    return await read()
  } catch (err) {
    failures.push(`${label}: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

async function countOrThrow(query: PromiseLike<unknown>): Promise<number> {
  const { count, error } = (await query) as CountResult
  if (error) throw new Error(error.message || 'count failed')
  if (count === null) throw new Error('the database sent no count')
  return count
}

interface AlertRow {
  fingerprint: string
  status: string
  severity: string
  updated_at: string | null
}

/** Start of the window alerts and failed emails are counted over. */
export const attentionSinceIso = (now: number = Date.now()): string =>
  new Date(now - ATTENTION_WINDOW_DAYS * DAY_MS).toISOString()

/** The alert rule, for one `system_errors` row. An alert is a fingerprint with such a row. */
export function rowNeedsAttention(row: AlertRow, sinceIso: string, ignored: ReadonlySet<string>): boolean {
  return (
    row.status === 'new' &&
    (ALERT_SEVERITIES as readonly string[]).includes(row.severity) &&
    row.updated_at !== null &&
    Date.parse(row.updated_at) >= Date.parse(sinceIso) &&
    !ignored.has(row.fingerprint)
  )
}

/** Distinct fingerprints that need attention. The query only narrows; `rowNeedsAttention` decides. */
async function countAlertGroups(supabase: ServiceClient, sinceIso: string): Promise<number> {
  const ignored = new Set(await readIgnoredFingerprints(supabase))
  const rows = await fetchAllRows<AlertRow>(
    (from, to) =>
      supabase
        .from('system_errors')
        .select('id, fingerprint, status, severity, updated_at')
        .eq('status', 'new')
        .in('severity', [...ALERT_SEVERITIES])
        .gte('updated_at', sinceIso)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: AlertRow[] | null; error: { message: string } | null }>
  )
  return new Set(rows.filter((row) => rowNeedsAttention(row, sinceIso, ignored)).map((row) => row.fingerprint)).size
}

/** The numbers behind the growth and email alerts. Same reads as `readHealth` on the learner site. */
async function readHealth(supabase: ServiceClient, failures: string[], now: number): Promise<HealthNumbers> {
  const ago = (days: number) => new Date(now - days * DAY_MS).toISOString()
  const until = new Date(now).toISOString()
  const head = { count: 'exact', head: true } as const
  const count = (label: string, query: PromiseLike<unknown>) => attempt(failures, label, () => countOrThrow(query))
  const lessons = (from: string, to: string) =>
    count(
      'lessons for alerts',
      supabase.from('user_lesson_progress').select('user_id', head).eq('status', 'completed').gte('completed_at', from).lt('completed_at', to)
    )
  const optOuts = (from: string, to: string) =>
    count(
      'unsubscribes',
      supabase
        .from('email_suppressions')
        .select('id', head)
        .in('reason', ['user_unsubscribe', 'spam_complaint'])
        .gte('suppressed_at', from)
        .lt('suppressed_at', to)
    )
  const sendsLeft = attempt(failures, 'email allowance', async () => {
    const days = [until.slice(0, 10), ago(1).slice(0, 10)]
    // Untyped: `email_provider_quota` is not in the generated types.
    const { data, error } = await (supabase as unknown as QuotaClient)
      .from('email_provider_quota')
      .select('provider, quota_day, sent_count, exhausted_at')
      .in('quota_day', days)
    if (error) throw new Error(error.message)
    return Math.min(...days.map((day) => sendsLeftOn(data ?? [], day)))
  })

  const [signupsLast3Days, week, before, out, outBefore, left] = await Promise.all([
    count('signups for alerts', supabase.from('users').select('id', head).gte('created_at', ago(3))),
    lessons(ago(7), until),
    lessons(ago(14), ago(7)),
    optOuts(ago(7), until),
    optOuts(ago(14), ago(7)),
    sendsLeft,
  ])
  return { signupsLast3Days, lessons: week, lessonsBefore: before, optOuts: out, optOutsBefore: outBefore, sendsLeft: left }
}

/** Reads every signal. Throws PartialSignalsError when anything failed, so it is not cached. */
async function readSignals(): Promise<OpsSignals> {
  const supabase = createServiceRoleClient()
  const now = Date.now()
  const checkedAt = new Date(now).toISOString()
  const attentionSince = attentionSinceIso(now)
  const daySince = new Date(now - DAY_MS).toISOString()
  const overdueBefore = new Date(now - QUEUE_OVERDUE_MINUTES * 60_000).toISOString()

  const failures: string[] = []
  const head = { count: 'exact', head: true } as const
  const count = (label: string, query: PromiseLike<unknown>) => attempt(failures, label, () => countOrThrow(query))
  const emails = () => supabase.from('email_queue').select('id', head)
  // Tables that held migrations create, so the generated types do not list them.
  const untyped = (table: string) =>
    (supabase as unknown as { from: (table: string) => UntypedTable }).from(table)

  /**
   * A count on a table that may not exist here: null when it does not. Not a `head` request,
   * because a missing table answers one with an empty 404, which reads as "no error".
   */
  const optionalCount = async (table: string, status: string): Promise<number | null> => {
    const result = await untyped(table).select('id', { count: 'exact' }).eq('status', status).limit(1)
    return isMissingTableError(result.error) ? null : countOrThrow(Promise.resolve(result))
  }

  let buildersAvailable = true
  const newBuildersRead = async (): Promise<number> => {
    const n = await optionalCount('builder_contributions', 'new')
    buildersAvailable = n !== null
    return n ?? 0
  }

  // The first read doubles as the latency probe: one indexed row.
  const started = Date.now()
  const probe = await supabase.from('users').select('id').limit(1)
  const databaseLatencyMs = Date.now() - started
  if (probe.error) throw new PartialSignalsError(UNREACHABLE_SIGNALS(checkedAt))

  const [
    contactMessages,
    failedEmails,
    pendingCapstones,
    pendingTestimonials,
    newFeedback,
    fellowRequests,
    newBuilders,
    systemAlerts,
    failed24h,
    delivered24h,
    pending,
    retrying,
    processing,
    overduePending,
    overdueRetrying,
    notificationEvents24h,
    cronJobs,
    health,
  ] = await Promise.all([
    count('contact messages', supabase.from('contact_messages').select('id', head).eq('status', 'new')),
    count('failed emails', emails().in('status', [...FAILED_EMAIL_STATUSES]).gte('failed_at', attentionSince)),
    count('capstones', supabase.from('capstone_submissions').select('id', head).eq('status', 'submitted')),
    count('testimonials', supabase.from('testimonials').select('id', head).eq('status', 'pending')),
    count('feedback', supabase.from('user_feedback').select('id', head).eq('status', 'new')),
    attempt(failures, 'fellow requests', async () => (await optionalCount('fellow_requests', 'pending')) ?? 0),
    attempt(failures, 'builder contributions', newBuildersRead),
    attempt(failures, 'system alerts', () => countAlertGroups(supabase, attentionSince)),
    count('failed emails 24h', emails().in('status', [...FAILED_EMAIL_STATUSES]).gte('failed_at', daySince)),
    count('delivered emails 24h', emails().eq('status', 'delivered').gte('delivered_at', daySince)),
    count('pending emails', emails().eq('status', 'pending')),
    count('retrying emails', emails().eq('status', 'retrying')),
    count('processing emails', emails().eq('status', 'processing')),
    count('overdue pending emails', emails().eq('status', 'pending').lte('scheduled_at', overdueBefore)),
    count('overdue retries', emails().eq('status', 'retrying').lte('next_retry_at', overdueBefore)),
    count('notification events', supabase.from('notification_events').select('id', head).gte('created_at', daySince)),
    attempt(failures, 'cron heartbeats', async () => {
      const { data, error } = await supabase
        .from('system_settings')
        .select('key, value')
        .like('key', `${CRON_HEARTBEAT_PREFIX}%`)
      if (error) throw new Error(error.message)
      return resolveCronHealth((data ?? []) as unknown as HeartbeatRow[])
    }),
    readHealth(supabase, failures, now),
  ])

  const signals: OpsSignals = {
    checkedAt,
    databaseReachable: true,
    databaseLatencyMs,
    attention: {
      contactMessages,
      failedEmails,
      pendingCapstones,
      pendingTestimonials,
      newFeedback,
      fellowRequests,
      newBuilders,
      systemAlerts,
    },
    alerts: healthAlerts(health),
    email: failed24h === null || delivered24h === null ? null : { failed24h, delivered24h },
    queue:
      pending === null || retrying === null || processing === null || overduePending === null || overdueRetrying === null
        ? null
        : { pending, retrying, processing, overdue: overduePending + overdueRetrying },
    notificationEvents24h,
    cronJobs,
    buildersAvailable,
    partial: failures.length > 0,
  }

  if (failures.length > 0) {
    console.warn('[ops-signals] partial read:', failures.join('; '))
    throw new PartialSignalsError(signals)
  }
  return signals
}

/**
 * Every operations signal, cached for 30 seconds under the admin-shell tag. Never throws: a
 * read that failed comes back as null with `partial: true`, and is never cached.
 */
export async function loadOpsSignals(): Promise<OpsSignals> {
  try {
    return await cacheWithMaxAge(readSignals, ['admin-ops-signals'], {
      revalidate: 30,
      tags: [ADMIN_CACHE_TAGS.shell],
    })()
  } catch (err) {
    if (err instanceof PartialSignalsError) return err.signals
    console.warn('[ops-signals] load failed:', err)
    return UNREACHABLE_SIGNALS(new Date().toISOString())
  }
}

/* ─── Health rules ─────────────────────────────────────────────────────────── */

const UNKNOWN: HealthResult = { status: 'unknown', summary: 'Status unavailable' }

export function databaseHealth(signals: OpsSignals): HealthResult {
  if (!signals.databaseReachable) return { status: 'down', summary: 'Not reachable' }
  return { status: 'healthy', summary: `Responded in ${signals.databaseLatencyMs} ms` }
}

export function emailHealth({ email }: OpsSignals): HealthResult {
  if (!email) return UNKNOWN
  const { failed24h, delivered24h } = email
  const finished = failed24h + delivered24h
  const degraded = failed24h >= FAILED_SENDS_LIMIT || (failed24h > 1 && failed24h / finished > FAILED_RATE_LIMIT)
  if (failed24h === 0) return { status: 'healthy', summary: `${formatNumber(delivered24h)} delivered in 24 hours` }
  return {
    status: degraded ? 'degraded' : 'healthy',
    summary: `${formatNumber(failed24h)} failed, ${formatNumber(delivered24h)} delivered in 24 hours`,
  }
}

export function queueHealth({ queue }: OpsSignals): HealthResult {
  if (!queue) return UNKNOWN
  if (queue.overdue > 0) {
    return { status: 'degraded', summary: `${pluralize(queue.overdue, 'email')} overdue by ${QUEUE_OVERDUE_MINUTES}+ minutes` }
  }
  const waiting = queue.pending + queue.retrying + queue.processing
  return { status: 'healthy', summary: waiting === 0 ? 'Nothing waiting' : `${formatNumber(waiting)} waiting, none overdue` }
}

export function notificationsHealth({ notificationEvents24h }: OpsSignals): HealthResult {
  if (notificationEvents24h === null) return UNKNOWN
  return { status: 'healthy', summary: `${pluralize(notificationEvents24h, 'event')} in 24 hours` }
}

export function schedulerHealth({ cronJobs }: OpsSignals): HealthResult {
  if (!cronJobs) return UNKNOWN
  const scheduled = cronJobs.filter((job) => job.state !== 'manual')
  const broken = scheduled.filter((job) => job.state === 'failed' || job.state === 'stale')
  if (broken.length > 0) {
    const first = broken[0]
    const what = first.state === 'failed' ? 'failed on its last run' : 'has stopped running'
    return {
      status: 'degraded',
      summary: broken.length === 1 ? `${first.name} ${what}` : `${broken.length} of ${scheduled.length} jobs need a look`,
    }
  }
  const reporting = scheduled.filter((job) => job.state === 'ok').length
  if (reporting === 0) return { status: 'unknown', summary: 'No runs recorded yet' }
  return {
    status: 'healthy',
    summary: reporting === scheduled.length ? `All ${reporting} jobs on time` : `${reporting} of ${scheduled.length} jobs reporting, all on time`,
  }
}

const SEVERITY_ORDER: HealthStatus[] = ['healthy', 'unknown', 'degraded', 'down']

/** The worst of the given statuses. `unknown` outranks healthy: an unread signal is not an all-clear. */
export function worstStatus(statuses: readonly HealthStatus[]): HealthStatus {
  return statuses.reduce<HealthStatus>(
    (worst, status) => (SEVERITY_ORDER.indexOf(status) > SEVERITY_ORDER.indexOf(worst) ? status : worst),
    'healthy'
  )
}

/** Overall platform status for the header and the System page. */
export function overallHealth(signals: OpsSignals): HealthStatus {
  if (!signals.databaseReachable) return 'down'
  return worstStatus([
    databaseHealth(signals).status,
    emailHealth(signals).status,
    queueHealth(signals).status,
    schedulerHealth(signals).status,
    // Something could not be read, so this is not an all-clear.
    signals.partial ? 'unknown' : 'healthy',
  ])
}

/* ─── Attention ────────────────────────────────────────────────────────────── */

interface AttentionDefinition {
  key: AttentionKey
  id: string
  label: string
  severity: 'critical' | 'warning'
  href: string
  actionLabel: string
  /** Sidebar entry whose badge includes this count. */
  navHref: string
}

const COMMUNICATIONS = '/admin/communications'
const MODERATION = '/admin/moderation'

const ATTENTION: readonly AttentionDefinition[] = [
  { key: 'systemAlerts', id: 'system-alerts', label: `Errors to check, last ${ATTENTION_WINDOW_DAYS} days`, severity: 'critical', href: '/admin/system?tab=alerts', actionLabel: 'View alerts', navHref: '/admin/system' },
  { key: 'failedEmails', id: 'failed-emails', label: `Failed emails, last ${ATTENTION_WINDOW_DAYS} days`, severity: 'critical', href: `${COMMUNICATIONS}?tab=queue&status=failed`, actionLabel: 'Open queue', navHref: COMMUNICATIONS },
  { key: 'contactMessages', id: 'contact-messages', label: 'New contact messages', severity: 'warning', href: `${COMMUNICATIONS}?tab=contact`, actionLabel: 'Open inbox', navHref: COMMUNICATIONS },
  { key: 'pendingCapstones', id: 'pending-capstones', label: 'Capstones to review', severity: 'warning', href: `${MODERATION}?tab=capstones`, actionLabel: 'Review', navHref: MODERATION },
  { key: 'pendingTestimonials', id: 'pending-testimonials', label: 'Testimonials to review', severity: 'warning', href: `${MODERATION}?tab=testimonials`, actionLabel: 'Review', navHref: MODERATION },
  { key: 'newFeedback', id: 'new-feedback', label: 'New feedback', severity: 'warning', href: `${MODERATION}?tab=feedback`, actionLabel: 'Read', navHref: MODERATION },
  { key: 'fellowRequests', id: 'fellow-requests', label: 'Fellow requests to review', severity: 'warning', href: `${MODERATION}?tab=fellow-requests`, actionLabel: 'Review', navHref: MODERATION },
  { key: 'newBuilders', id: 'new-builders', label: 'New builder contributions', severity: 'warning', href: '/admin/builders?status=new', actionLabel: 'Review', navHref: '/admin/builders' },
]

const ALERTS: Record<HealthAlertKey, { severity: 'critical' | 'warning'; href: string; actionLabel: string }> = {
  noSignups: { severity: 'warning', href: '/admin/analytics?tab=growth', actionLabel: 'View growth' },
  lessonsDown: { severity: 'warning', href: '/admin/analytics?tab=learning', actionLabel: 'View learning' },
  optOutsUp: { severity: 'warning', href: `${COMMUNICATIONS}?tab=automations`, actionLabel: 'View emails' },
  lowReserve: { severity: 'critical', href: COMMUNICATIONS, actionLabel: 'View sending' },
}

/**
 * The alerts, then one row per source in priority order. A count that could not be read is left
 * out (see `partial`). With `keys`, only those counts and the alerts about email.
 */
export function buildAttentionItems(signals: OpsSignals, keys?: readonly AttentionKey[]): AdminAttentionItem[] {
  const alerts = signals.alerts
    .filter(({ key }) => !keys || ALERTS[key].href.startsWith(COMMUNICATIONS))
    .map(({ key, message }): AdminAttentionItem => ({ id: `alert-${key}`, label: message, count: null, ...ALERTS[key] }))
  const counts = ATTENTION.filter((def) => !keys || keys.includes(def.key)).flatMap((def) => {
    const count = signals.attention[def.key]
    if (count === null || (def.key === 'newBuilders' && !signals.buildersAvailable)) return []
    return [{ id: def.id, label: def.label, count, severity: count > 0 ? def.severity : 'healthy', href: def.href, actionLabel: def.actionLabel } as const]
  })
  return [...alerts, ...counts]
}

/** Badge counts keyed by sidebar href. */
export function buildNavBadges(signals: OpsSignals): Record<string, number> {
  const badges: Record<string, number> = {}
  for (const def of ATTENTION) badges[def.navHref] = (badges[def.navHref] ?? 0) + (signals.attention[def.key] ?? 0)
  return badges
}
