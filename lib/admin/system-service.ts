import { createServiceRoleClient } from '../supabase'
import { AdminConsoleService } from './service'
import { auditActionLabel, auditActionsLabelled } from './audit-labels'
import { runCountedPage, type RangeableCountQuery } from './counted-page'
import { ADMIN_TIME_ZONE, EMPTY_VALUE, formatDateTime, formatNumber } from './format'
import { buildIlikeOrFilter, escapeIlikeTerm } from './search-filter'
import { dayBounds, isValidDay } from './security-digest/time'
import type { CronJobState } from './cron-jobs'
import {
  QUEUE_OVERDUE_MINUTES,
  databaseHealth,
  emailHealth,
  loadOpsSignals,
  notificationsHealth,
  overallHealth,
  queueHealth,
  schedulerHealth,
  worstStatus,
  type HealthResult,
  type OpsSignals,
} from './ops-signals'
import { logErrorReport } from '@/lib/monitoring/logger'
import { listErrorGroups, type ErrorGroupFilters } from './error-groups'
import { fetchAllRows } from '@/lib/db/pagination'
import type {
  AdminSystemHealthOverview,
  AdminSystemServiceStatus,
  AdminSystemServiceDetail,
  AdminSystemIntegration,
  AdminSystemRecentError,
  AdminErrorGroupResult,
  AdminErrorIncident,
  AdminAuditEntry,
  AdminAuditLogResult,
  AdminAuthHealthTelemetry,
} from './types'

/**
 * System Workspace data service (Phase 7).
 *
 * Health, service status, operational diagnostics, error grouping and the
 * audit log. Follows the extracted-service pattern (DashboardService /
 * CommunicationsService): raw row fetching lives here, and every method
 * degrades to an honest fallback (empty / `unknown`) rather than fabricating
 * a healthy state when telemetry is unavailable.
 */

/** Database size included in the Supabase free plan, and the share of it worth a warning. */
const FREE_PLAN_BYTES = 500 * 1024 * 1024
const STORAGE_ALERT_SHARE = 0.7
/** `system_settings` row recording when the storage alert was last sent. */
const STORAGE_ALERT_KEY = 'database_size_alert'
const DAY_MS = 86_400_000
const formatMegabytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`
const environmentName = () => process.env.VERCEL_ENV || process.env.NODE_ENV || 'development'

const CRON_STATE_LABEL: Record<CronJobState, string> = {
  ok: 'On time',
  failed: 'Failed',
  stale: 'Late',
  never: 'No run recorded',
  manual: 'Runs by hand',
}

/** The `system_errors` categories that belong to each service card. */
const SERVICE_ERROR_CATEGORIES = {
  database: ['db', 'system'],
  auth: ['auth', 'verification'],
  email: ['email', 'resend', 'brevo'],
  queue: ['queue'],
  scheduler: ['cron'],
} as const

interface AuthErrorRow extends AdminSystemRecentError {
  details?: Record<string, unknown> | null
}

/** Newest errors for a service card. `recentErrorsFailed` means unknown, not none. */
type RecentErrors = Pick<AdminSystemServiceDetail, 'recentErrors' | 'recentErrorsFailed'>

export class SystemService {
  /**
   * Health overview for the System page: one card per service, the overall status, the
   * scheduled jobs and the external integrations. The statuses come from the shared rules in
   * ops-signals.ts, so this page, the dashboard and the header always agree. A signal that
   * could not be read is `unknown`, never healthy.
   */
  public static async getHealthOverview(): Promise<AdminSystemHealthOverview> {
    try {
      const { signals, authAvailable, dbSizeBytes } = await this.getBaseTelemetry()
      const services = this.buildServiceStatuses(signals, authAvailable, dbSizeBytes)
      return {
        overallStatus: authAvailable ? overallHealth(signals) : worstStatus([overallHealth(signals), 'degraded']),
        environment: environmentName(),
        nextVersion: '',
        lastCheckedAt: signals.checkedAt,
        databaseLatencyMs: signals.databaseLatencyMs,
        services,
        cronJobs: signals.cronJobs ?? [],
        integrations: this.getIntegrationStatus(signals.databaseReachable),
        ...(signals.databaseReachable ? {} : { failed: true }),
      }
    } catch (err) {
      console.warn('[SystemService] getHealthOverview failed:', err)
      await this.reportFailure('admin.system.health_overview', 'System health overview could not be loaded', err)
      return {
        overallStatus: 'unknown',
        environment: environmentName(),
        nextVersion: '',
        lastCheckedAt: new Date().toISOString(),
        databaseLatencyMs: null,
        services: [],
        cronJobs: [],
        integrations: this.getIntegrationStatus(false),
        failed: true,
      }
    }
  }

  private static buildServiceStatuses(
    signals: OpsSignals,
    authAvailable: boolean,
    dbSizeBytes: number | null
  ): AdminSystemServiceStatus[] {
    const lastChecked = signals.checkedAt
    const database = databaseHealth(signals)
    const auth: HealthResult = authAvailable
      ? { status: 'healthy', summary: 'Reachable' }
      : { status: 'degraded', summary: 'Not reachable' }
    return [
      {
        id: 'database',
        label: 'Database',
        lastChecked,
        ...database,
        summary: dbSizeBytes === null ? database.summary : `${database.summary}, ${formatMegabytes(dbSizeBytes)} used`,
        detail: 'Supabase Postgres',
      },
      { id: 'auth', label: 'Sign-in', lastChecked, ...auth, detail: 'Supabase Auth' },
      { id: 'email', label: 'Email', lastChecked, ...emailHealth(signals), detail: 'Sends in the last 24 hours' },
      { id: 'queue', label: 'Email queue', lastChecked, ...queueHealth(signals), detail: 'Emails waiting to send' },
      {
        id: 'notifications',
        label: 'In-app notifications',
        lastChecked,
        ...notificationsHealth(signals),
        detail: 'Events from learning activity',
      },
      { id: 'scheduler', label: 'Scheduler', lastChecked, ...schedulerHealth(signals), detail: 'Scheduled jobs on the learner site' },
    ]
  }

  /**
   * Detail payload for every service (status, metrics, recent failures).
   * Computed server-side so the detail drawer opens instantly.
   */
  public static async getServiceDetails(): Promise<Record<string, AdminSystemServiceDetail>> {
    try {
      return await this.buildServiceDetails()
    } catch (err) {
      // DB unreachable → honest fallback: every service reports `unknown`
      // rather than a fabricated healthy state.
      console.warn('[SystemService] getServiceDetails failed:', err)
      await this.reportFailure('admin.system.service_details', 'System service details could not be loaded', err)
      const lastChecked = new Date().toISOString()
      const fallback: AdminSystemServiceDetail = {
        id: 'database',
        label: 'Database',
        status: 'unknown',
        lastChecked,
        summary: 'Unavailable',
        metrics: [],
      }
      const unread: RecentErrors = { recentErrors: [], recentErrorsFailed: true }
      return {
        database: { ...fallback, ...unread, id: 'database', label: 'Database' },
        auth: { ...fallback, ...unread, id: 'auth', label: 'Authentication' },
        email: { ...fallback, ...unread, id: 'email', label: 'Email' },
        notifications: { ...fallback, id: 'notifications', label: 'Notifications' },
        queue: { ...fallback, ...unread, id: 'queue', label: 'Queue' },
        scheduler: { ...fallback, ...unread, id: 'scheduler', label: 'Scheduler' },
      }
    }
  }

  private static async buildServiceDetails(): Promise<Record<string, AdminSystemServiceDetail>> {
    const { supabase, signals, authAvailable, dbSizeBytes } = await this.getBaseTelemetry()

    const [queue, database, auth, email, queueErrors, scheduler] = await Promise.all([
      AdminConsoleService.getEmailQueueOverview(),
      this.fetchRecentErrors(supabase, SERVICE_ERROR_CATEGORIES.database),
      this.fetchRecentErrors(supabase, SERVICE_ERROR_CATEGORIES.auth),
      this.fetchRecentErrors(supabase, SERVICE_ERROR_CATEGORIES.email),
      this.fetchRecentErrors(supabase, SERVICE_ERROR_CATEGORIES.queue),
      this.fetchRecentErrors(supabase, SERVICE_ERROR_CATEGORIES.scheduler),
    ])

    const checked = { label: 'Last checked', value: formatDateTime(signals.checkedAt) }
    const metric = (label: string, value: number | null | undefined) => ({ label, value: formatNumber(value) })
    const allTime = queue.failed ? null : queue

    const extra: Record<AdminSystemServiceStatus['id'], RecentErrors & Pick<AdminSystemServiceDetail, 'metrics' | 'note'>> = {
      database: {
        metrics: [
          { label: 'Response time', value: signals.databaseLatencyMs === null ? EMPTY_VALUE : `${signals.databaseLatencyMs} ms` },
          {
            label: 'Storage',
            value:
              dbSizeBytes === null
                ? 'Not available'
                : `${formatMegabytes(dbSizeBytes)} of 500 MB (${((dbSizeBytes / FREE_PLAN_BYTES) * 100).toFixed(1)}%)`,
          },
          { label: 'Environment', value: environmentName() },
          checked,
        ],
        ...database,
      },
      auth: { metrics: [{ label: 'Auth API', value: authAvailable ? 'Reachable' : 'Not reachable' }, checked], ...auth },
      email: {
        metrics: [
          metric('Delivered, 24 hours', signals.email?.delivered24h),
          metric('Failed, 24 hours', signals.email?.failed24h),
          metric('Delivered, all time', allTime?.deliveredCount),
          metric('Failed, all time', allTime ? allTime.failedCount + allTime.deadLetterCount : null),
        ],
        ...email,
        note: 'Failed counts sends that gave up, including those that ran out of retries. Email needs a look when 5 or more sends fail in 24 hours, or 2 or more and over 10%.',
      },
      queue: {
        metrics: [
          metric('Pending', signals.queue?.pending),
          metric('Retrying', signals.queue?.retrying),
          metric('Sending now', signals.queue?.processing),
          metric(`Overdue by ${QUEUE_OVERDUE_MINUTES}+ minutes`, signals.queue?.overdue),
        ],
        ...queueErrors,
        note: `The queue needs a look only when an email is still waiting ${QUEUE_OVERDUE_MINUTES} minutes after it was due.`,
      },
      notifications: {
        metrics: [metric('Events, 24 hours', signals.notificationEvents24h)],
        note: 'In-app notifications are written straight to the database, so they need the database to work. Their errors are not recorded separately, so no errors are listed here. The event log is under Communications, In-app.',
      },
      scheduler: {
        metrics: (signals.cronJobs ?? []).map((job) => ({
          label: job.name,
          value: job.lastRunAt ? `${CRON_STATE_LABEL[job.state]}, last run ${formatDateTime(job.lastRunAt)}` : CRON_STATE_LABEL[job.state],
        })),
        ...scheduler,
        note: 'Each job notes when it finishes. A job is late when it has not succeeded for twice its schedule.',
      },
    }

    return Object.fromEntries(
      this.buildServiceStatuses(signals, authAvailable, dbSizeBytes).map((service) => [
        service.id,
        {
          id: service.id,
          label: service.label,
          status: service.status,
          lastChecked: service.lastChecked,
          summary: service.summary,
          ...extra[service.id],
        },
      ])
    )
  }

  /**
   * One page of `system_errors` groups for the Errors tab (see error-groups.ts), or
   * `failed: true` when the rows cannot be read.
   */
  public static async getErrorGroups(params: ErrorGroupFilters): Promise<AdminErrorGroupResult> {
    try {
      return await listErrorGroups(params)
    } catch (err) {
      await this.reportFailure('admin.system.error_groups', 'System error groups could not be loaded', err)
      return { groups: [], total: 0, page: 1, pageSize: params.pageSize ?? 25, totalPages: 1, failed: true }
    }
  }

  /**
   * The newest row of one error group, with its full (already redacted) details, for
   * the error drawer. Null when the fingerprint has no rows.
   */
  public static async getLatestIncident(fingerprint: string): Promise<AdminErrorIncident | null> {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('system_errors')
      .select(
        'id, fingerprint, timestamp, updated_at, first_seen_at, severity, status, category, operation, message, occurrence_count, user_id, details'
      )
      .eq('fingerprint', fingerprint)
      .order('timestamp', { ascending: false })
      .limit(1)
    if (error) throw new Error(error.message)
    const row = (data || [])[0] as
      | {
          id: string
          fingerprint: string
          timestamp: string
          updated_at: string | null
          first_seen_at: string | null
          severity: string
          status: string
          category: string
          operation: string
          message: string
          occurrence_count: number | null
          user_id: string | null
          details: unknown
        }
      | undefined
    if (!row) return null
    return {
      id: String(row.id),
      fingerprint: String(row.fingerprint),
      timestamp: String(row.timestamp),
      updatedAt: row.updated_at ? String(row.updated_at) : null,
      firstSeenAt: row.first_seen_at ? String(row.first_seen_at) : null,
      severity: String(row.severity),
      status: String(row.status),
      category: String(row.category),
      operation: String(row.operation),
      message: String(row.message),
      occurrenceCount: Math.max(1, Number(row.occurrence_count) || 1),
      userId: row.user_id ? String(row.user_id) : null,
      details:
        row.details && typeof row.details === 'object' && !Array.isArray(row.details)
          ? (row.details as Record<string, unknown>)
          : null,
    }
  }

  /**
   * One page of `admin_audit_logs`, newest first. Text filters match part of the value, and
   * `action` also matches the plain-language label. `from` and `to` are either instants or
   * calendar days (YYYY-MM-DD, India time, both days included).
   */
  public static async getAuditLog(params: {
    admin?: string
    action?: string
    target?: string
    from?: string
    to?: string
    page?: number
    pageSize?: number
  }): Promise<AdminAuditLogResult> {
    const supabase = createServiceRoleClient()
    const page = Math.max(1, Number(params.page) || 1)
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 25))
    const admin = params.admin?.trim()
    const action = params.action?.trim()
    const target = params.target?.trim()

    const build = () => {
      let query = supabase
        .from('admin_audit_logs')
        .select('id, admin_user_id, admin_email, action, target_resource, target_id, metadata, created_at', {
          count: 'exact',
        })
      if (admin) query = query.ilike('admin_email', `%${escapeIlikeTerm(admin)}%`)
      if (action) {
        const labelled = auditActionsLabelled(action)
        const byKey = buildIlikeOrFilter(['action'], action)
        query = query.or(labelled.length > 0 ? `${byKey},action.in.(${labelled.join(',')})` : byKey)
      }
      if (target) query = query.or(buildIlikeOrFilter(['target_resource', 'target_id'], target))
      if (params.from) {
        query = query.gte('created_at', isValidDay(params.from) ? dayBounds(params.from, ADMIN_TIME_ZONE).startIso : params.from)
      }
      if (params.to) {
        query = isValidDay(params.to)
          ? query.lt('created_at', dayBounds(params.to, ADMIN_TIME_ZONE).endIso)
          : query.lte('created_at', params.to)
      }

      return query.order('created_at', { ascending: false }).order('id', { ascending: false })
    }

    try {
      const { rows, total } = await runCountedPage<{
        id: string
        admin_user_id: string | null
        admin_email: string
        action: string
        target_resource: string
        target_id: string | null
        metadata: Record<string, unknown> | null
        created_at: string
      }>(() => build() as unknown as RangeableCountQuery, (page - 1) * pageSize, page * pageSize - 1)
      const entries: AdminAuditEntry[] = rows.map((r) => ({
        id: String(r.id),
        adminId: r.admin_user_id ? String(r.admin_user_id) : null,
        adminEmail: String(r.admin_email),
        action: String(r.action),
        label: auditActionLabel(String(r.action)),
        targetResource: String(r.target_resource),
        targetId: r.target_id ? String(r.target_id) : null,
        details: r.metadata && typeof r.metadata === 'object' ? r.metadata : null,
        createdAt: String(r.created_at),
      }))

      return { entries, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
    } catch (err) {
      console.warn('[SystemService] getAuditLog failed:', err)
      await this.reportFailure('admin.system.audit_log', 'Admin audit log could not be loaded', err)
      return { entries: [], total: 0, page, pageSize, totalPages: 1, failed: true }
    }
  }

  /* ─── Private helpers ─────────────────────────────────────────────────── */

  /**
   * Records a failure that a method answers with an honest fallback (`failed: true`,
   * `unknown`) instead of throwing. Without it the System page showed the fallback
   * while nothing reached `system_errors`, so the failure behind it was invisible.
   * Never throws: the fallback is still returned if the incident write fails too.
   */
  private static async reportFailure(operation: string, summary: string, err: unknown): Promise<void> {
    try {
      await logErrorReport(
        {
          domain: 'admin',
          kind: 'unexpected',
          operation,
          summary,
          details: { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) },
        },
        { error: err }
      )
    } catch {
      // Instrumentation must not change the fallback the caller returns.
    }
  }

  /**
   * Database size from the `get_database_size_bytes` function, or null when it cannot be
   * read. Sends the storage alert, at most once a day, when the free plan is filling up.
   */
  private static async getDatabaseSizeBytes(
    supabase: ReturnType<typeof createServiceRoleClient>
  ): Promise<number | null> {
    try {
      const { data, error } = await supabase.rpc('get_database_size_bytes')
      if (error || typeof data !== 'number') return null
      if (data >= STORAGE_ALERT_SHARE * FREE_PLAN_BYTES) await this.sendStorageAlert(supabase, data)
      return data
    } catch {
      return null
    }
  }

  private static async sendStorageAlert(
    supabase: ReturnType<typeof createServiceRoleClient>,
    sizeBytes: number
  ): Promise<void> {
    try {
      if (!(await this.claimStorageAlert(supabase))) return
      const { deliverOutOfBandAlert } = await import('@/lib/monitoring/out-of-band-alert')
      const used = ((sizeBytes / FREE_PLAN_BYTES) * 100).toFixed(1)
      const result = await deliverOutOfBandAlert({
        incidentId: STORAGE_ALERT_KEY,
        severity: 'critical',
        kind: 'db_size_threshold',
        domain: 'db',
        operation: 'system.database_size_monitor',
        message: `Database storage is at ${formatMegabytes(sizeBytes)}, ${used}% of the 500 MB free plan.`,
        nextAction: 'Run the cleanup job, or move to a larger plan.',
        fingerprint: 'db-size-70-percent-alert',
      })
      // Nobody was told, so the next look at this page may try again.
      if (!result.delivered && result.reason === 'failed') await this.stampStorageAlert(supabase, new Date(0)).select('key')
    } catch (err) {
      console.warn('[SystemService] Storage alert failed:', err)
    }
  }

  private static stampStorageAlert(supabase: ReturnType<typeof createServiceRoleClient>, at: Date) {
    const row = { value: { lastSentAt: at.toISOString() }, updated_at: at.toISOString() }
    return supabase.from('system_settings').update(row).eq('key', STORAGE_ALERT_KEY)
  }

  /**
   * Takes today's turn to send the alert. One conditional update decides, so two servers
   * looking at the same moment cannot both send; it used to be a variable in each server's
   * memory, and every new server sent its own.
   */
  private static async claimStorageAlert(supabase: ReturnType<typeof createServiceRoleClient>): Promise<boolean> {
    const now = new Date()
    const { data, error } = await this.stampStorageAlert(supabase, now)
      .lt('updated_at', new Date(now.getTime() - DAY_MS).toISOString())
      .select('key')
    if (error) return false
    if (data && data.length > 0) return true
    // No row to update: either it was sent in the last day, or this is the first time ever.
    const { error: insertError } = await supabase.from('system_settings').insert({
      key: STORAGE_ALERT_KEY,
      value: { lastSentAt: now.toISOString() },
      updated_at: now.toISOString(),
    })
    return !insertError
  }

  private static async getBaseTelemetry() {
    const supabase = createServiceRoleClient()
    const [signals, authAvailable, dbSizeBytes] = await Promise.all([
      loadOpsSignals(),
      this.checkAuthAvailability(supabase),
      this.getDatabaseSizeBytes(supabase),
    ])
    return { supabase, signals, authAvailable, dbSizeBytes }
  }

  /** Whether the Supabase Auth admin API is reachable (drives Auth status). */
  private static async checkAuthAvailability(
    supabase: ReturnType<typeof createServiceRoleClient>
  ): Promise<boolean> {
    try {
      // A failed call still returns `data.users` as an empty list; only `error` tells.
      const { error } = await supabase.auth.admin.listUsers({ perPage: 1 })
      return !error
    } catch {
      return false
    }
  }

  /**
   * Aggregates authentication error telemetry for the Admin System Observability tab (Phase 6).
   */
  public static async getAuthHealthTelemetry(): Promise<AdminAuthHealthTelemetry> {
    // `unknown`, never `healthy`: zero failures read from a query that failed is not
    // an all-clear, and the console must say it cannot tell.
    const fallback: AdminAuthHealthTelemetry = {
      status: 'unknown',
      failures24h: 0,
      failures7d: 0,
      providerFailures24h: 0,
      networkFailures24h: 0,
      isSpikeDetected: false,
      topCategories: [],
      recentFailures: [],
      lastCheckedAt: new Date().toISOString(),
    }

    try {
      const supabase = createServiceRoleClient()
      const now = new Date()
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
      const fifteenMinsAgo = new Date(now.getTime() - 15 * 60 * 1000).toISOString()

      const [rows, weekErrors, recentSpikeErrors] = await Promise.all([
        fetchAllRows<AuthErrorRow>(
          (from, to) =>
            supabase
              .from('system_errors')
              .select('id, timestamp, severity, operation, message, details')
              .eq('category', 'auth')
              .gte('timestamp', oneDayAgo)
              .order('timestamp', { ascending: false })
              .order('id')
              .range(from, to) as unknown as PromiseLike<{ data: AuthErrorRow[] | null; error: { message: string } | null }>
        ),
        supabase
          .from('system_errors')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'auth')
          .gte('timestamp', sevenDaysAgo),
        supabase
          .from('system_errors')
          .select('id', { count: 'exact', head: true })
          .eq('category', 'auth')
          .in('severity', ['critical', 'error'])
          .gte('timestamp', fifteenMinsAgo),
      ])

      // supabase-js returns a failed query instead of throwing it.
      const queryError = weekErrors.error || recentSpikeErrors.error
      if (queryError) throw new Error(queryError.message || 'auth telemetry query failed')

      const categoryMap = new Map<string, number>()
      let providerFailures24h = 0
      let networkFailures24h = 0

      for (const row of rows) {
        const code = (row.details?.errorCode as string) || row.operation || 'AUTH_UNKNOWN_ERROR'
        categoryMap.set(code, (categoryMap.get(code) || 0) + 1)

        if (code === 'AUTH_PROVIDER_UNAVAILABLE' || row.severity === 'critical') {
          providerFailures24h += 1
        }
        if (code === 'AUTH_NETWORK_ERROR') {
          networkFailures24h += 1
        }
      }

      const topCategories = Array.from(categoryMap.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count)

      const spikeCount = recentSpikeErrors.count || 0
      const isSpikeDetected = spikeCount >= 5

      let status: 'healthy' | 'degraded' | 'critical' = 'healthy'
      if (isSpikeDetected || providerFailures24h >= 10) {
        status = 'critical'
      } else if (rows.length > 20 || providerFailures24h > 0 || networkFailures24h > 15) {
        status = 'degraded'
      }

      return {
        status,
        failures24h: rows.length,
        failures7d: weekErrors.count ?? rows.length,
        providerFailures24h,
        networkFailures24h,
        isSpikeDetected,
        topCategories,
        recentFailures: rows.slice(0, 10).map((r) => ({
          id: String(r.id),
          timestamp: String(r.timestamp),
          severity: String(r.severity),
          operation: String(r.operation),
          message: String(r.message),
        })),
        lastCheckedAt: now.toISOString(),
      }
    } catch (err) {
      console.warn('[SystemService] getAuthHealthTelemetry failed:', err)
      await this.reportFailure('admin.system.auth_health', 'Authentication health telemetry could not be loaded', err)
      return fallback
    }
  }

  /** The ten newest `system_errors` rows in the given categories. */
  private static async fetchRecentErrors(
    supabase: ReturnType<typeof createServiceRoleClient>,
    categories: readonly string[]
  ): Promise<RecentErrors> {
    const { data, error } = await supabase
      .from('system_errors')
      .select('id, timestamp, severity, operation, message')
      .in('category', [...categories])
      .order('timestamp', { ascending: false })
      .order('id')
      .limit(10)
    if (error) {
      console.warn('[SystemService] Recent errors could not be read:', error.message)
      return { recentErrors: [], recentErrorsFailed: true }
    }
    return { recentErrors: (data ?? []) as unknown as AdminSystemRecentError[] }
  }

  /** External services the console depends on. Only the database is checked live. */
  private static getIntegrationStatus(databaseReachable: boolean): AdminSystemIntegration[] {
    const hasResendKey = Boolean(process.env.RESEND_API_KEY)
    // Admin split: run-now calls the learner site's cron routes, which needs both values.
    const canRunJobs = Boolean(process.env.CRON_SECRET) && Boolean(process.env.LEARNER_SITE_URL)

    return [
      {
        id: 'database',
        name: 'Supabase database',
        description: databaseReachable ? 'Answered a live check' : 'Did not answer a live check',
        configured: true,
        monitored: true,
        healthy: databaseReachable,
      },
      {
        id: 'resend',
        name: 'Resend',
        description: hasResendKey ? 'The API key is set' : 'Set RESEND_API_KEY to send email through Resend',
        configured: hasResendKey,
        monitored: false,
        healthy: hasResendKey,
      },
      {
        id: 'cron',
        name: 'Scheduled jobs',
        description: canRunJobs
          ? 'Jobs can be run by hand from this console'
          : 'Set CRON_SECRET and LEARNER_SITE_URL to run jobs from this console',
        configured: canRunJobs,
        monitored: false,
        healthy: canRunJobs,
      },
    ]
  }
}
