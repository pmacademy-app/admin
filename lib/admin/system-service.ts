import { createServiceRoleClient } from '../supabase'
import { AdminConsoleService } from './service'
import { fetchAllRows } from '@/lib/db/pagination'
import { EMPTY_VALUE, formatDateTime, formatNumber } from './format'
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
import { readIgnoredFingerprints } from './monitoring-ignore-service'
import type {
  AdminSystemHealthOverview,
  AdminSystemServiceStatus,
  AdminSystemServiceDetail,
  AdminSystemRecentError,
  AdminErrorGroup,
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

/** Database size included in the Supabase free plan. */
const FREE_PLAN_BYTES = 500 * 1024 * 1024
const formatMegabytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`
const environmentName = () => process.env.VERCEL_ENV || process.env.NODE_ENV || 'development'

const CRON_STATE_LABEL: Record<CronJobState, string> = {
  ok: 'On time',
  failed: 'Failed',
  stale: 'Late',
  never: 'No run recorded',
  manual: 'Runs by hand',
}

interface SystemErrorRow {
  id: string
  fingerprint: string
  severity: string
  category: string
  operation: string
  message: string
  status: string
  timestamp: string
  updated_at: string | null
  first_seen_at: string | null
  occurrence_count: number | null
  app: string | null
  release: string | null
  regression: string | null
}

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
        recentErrors: [],
      }
      return {
        database: { ...fallback, id: 'database', label: 'Database' },
        auth: { ...fallback, id: 'auth', label: 'Authentication' },
        email: { ...fallback, id: 'email', label: 'Email' },
        notifications: { ...fallback, id: 'notifications', label: 'Notifications' },
        queue: { ...fallback, id: 'queue', label: 'Queue' },
        scheduler: { ...fallback, id: 'scheduler', label: 'Scheduler' },
      }
    }
  }

  private static async buildServiceDetails(): Promise<Record<string, AdminSystemServiceDetail>> {
    const { supabase, signals, authAvailable, dbSizeBytes } = await this.getBaseTelemetry()

    const [queue, database, auth, email, queueErrors, scheduler] = await Promise.all([
      AdminConsoleService.getEmailQueueOverview(),
      this.fetchRecentErrors(supabase, ['system'], 10),
      this.fetchRecentErrors(supabase, ['auth'], 10),
      this.fetchRecentErrors(supabase, ['resend'], 10),
      this.fetchRecentErrors(supabase, ['queue'], 10),
      this.fetchRecentErrors(supabase, ['cron'], 10),
    ])

    const checked = { label: 'Last checked', value: formatDateTime(signals.checkedAt) }
    const metric = (label: string, value: number | null | undefined) => ({ label, value: formatNumber(value) })
    const allTime = queue.failed ? null : queue

    const extra: Record<AdminSystemServiceStatus['id'], Pick<AdminSystemServiceDetail, 'metrics' | 'recentErrors' | 'note'>> = {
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
        recentErrors: database,
      },
      auth: { metrics: [{ label: 'Auth API', value: authAvailable ? 'Reachable' : 'Not reachable' }, checked], recentErrors: auth },
      email: {
        metrics: [
          metric('Delivered, 24 hours', signals.email?.delivered24h),
          metric('Failed, 24 hours', signals.email?.failed24h),
          metric('Delivered, all time', allTime?.deliveredCount),
          metric('Failed, all time', allTime ? allTime.failedCount + allTime.deadLetterCount : null),
        ],
        recentErrors: email,
        note: 'Failed counts sends that gave up, including those that ran out of retries. Email is marked degraded when 5 or more sends, or over 10%, fail in 24 hours.',
      },
      queue: {
        metrics: [
          metric('Pending', signals.queue?.pending),
          metric('Retrying', signals.queue?.retrying),
          metric('Sending now', signals.queue?.processing),
          metric(`Overdue by ${QUEUE_OVERDUE_MINUTES}+ minutes`, signals.queue?.overdue),
        ],
        recentErrors: queueErrors,
        note: `The queue is marked degraded only when an email is still waiting ${QUEUE_OVERDUE_MINUTES} minutes after it was due.`,
      },
      notifications: {
        metrics: [metric('Events, 24 hours', signals.notificationEvents24h)],
        recentErrors: [],
        note: 'In-app notifications are written straight to the database, so they work whenever the database does. The event log is under Communications, In-app.',
      },
      scheduler: {
        metrics: (signals.cronJobs ?? []).map((job) => ({
          label: job.name,
          value: job.lastRunAt ? `${CRON_STATE_LABEL[job.state]}, last run ${formatDateTime(job.lastRunAt)}` : CRON_STATE_LABEL[job.state],
        })),
        recentErrors: scheduler,
        note: 'Each job records a heartbeat when it finishes. A job is late when it has not succeeded for twice its schedule.',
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
   * Grouped operational errors from `system_errors`, aggregated by fingerprint.
   *
   * Each row is already a deduplicated incident carrying its own `occurrence_count`
   * (the logger increments it instead of inserting), so a group's occurrences are
   * SUM(occurrence_count), its last seen is MAX(updated_at) (the last occurrence, not
   * the insert time) and its first seen is MIN(first_seen_at). Groups sort by last
   * seen, newest first. Filtering is applied before grouping so counts stay exact;
   * grouping and pagination happen in memory (the table stays small because of the
   * dedup).
   *
   * Fingerprints on the monitoring ignore list are hidden unless `showIgnored`. If
   * the list cannot be read nothing is hidden, and the result says so.
   */
  public static async getErrorGroups(params: {
    severity?: string
    category?: string
    status?: string
    app?: string
    release?: string
    showIgnored?: boolean
    page?: number
    pageSize?: number
  }): Promise<AdminErrorGroupResult> {
    const supabase = createServiceRoleClient()
    const page = Math.max(1, Number(params.page) || 1)
    const pageSize = Math.min(100, Math.max(5, Number(params.pageSize) || 25))
    const severity = params.severity && params.severity !== 'all' ? params.severity : null
    const category = params.category && params.category !== 'all' ? params.category : null
    const status = params.status && params.status !== 'all' ? params.status : null
    const app = params.app === 'web' || params.app === 'admin' ? params.app : null
    const release = params.release?.trim() && /^[A-Za-z0-9._-]{1,40}$/.test(params.release.trim())
      ? params.release.trim()
      : null

    try {
      const [rows, ignoreList] = await Promise.all([
        fetchAllRows<SystemErrorRow>((from, to) => {
          let query = supabase
            .from('system_errors')
            .select(
              'id, fingerprint, severity, category, operation, message, status, timestamp, updated_at, first_seen_at, occurrence_count, app:details->>app, release:details->>release, regression:details->>regression'
            )
            .order('timestamp', { ascending: false })
            .order('id')
            .range(from, to)
          if (severity) query = query.eq('severity', severity)
          if (category) query = query.eq('category', category)
          if (status) query = query.eq('status', status)
          if (app) query = query.eq('details->>app', app)
          if (release) query = query.eq('details->>release', release)
          return query as unknown as PromiseLike<{ data: SystemErrorRow[] | null; error: { message: string } | null }>
        }),
        readIgnoredFingerprints(supabase).then(
          (list) => ({ ok: true as const, set: new Set(list) }),
          (err: unknown) => {
            void this.reportFailure('admin.system.ignore_list_read', 'Monitoring ignore list could not be read', err)
            return { ok: false as const, set: new Set<string>() }
          }
        ),
      ])

      // Rows arrive newest-first, so the first row per fingerprint carries the
      // current severity, status, app, release and regression flag.
      const groups = new Map<string, AdminErrorGroup>()
      for (const row of rows) {
        const occurrences = Math.max(1, Number(row.occurrence_count) || 1)
        const firstSeen = row.first_seen_at || row.timestamp
        const lastSeen = row.updated_at || row.timestamp
        const existing = groups.get(row.fingerprint)
        if (existing) {
          existing.occurrences += occurrences
          if (firstSeen < existing.firstSeen) existing.firstSeen = firstSeen
          if (lastSeen > existing.lastSeen) existing.lastSeen = lastSeen
        } else {
          groups.set(row.fingerprint, {
            fingerprint: row.fingerprint,
            severity: row.severity as AdminErrorGroup['severity'],
            category: row.category,
            operation: row.operation,
            message: row.message,
            status: row.status as AdminErrorGroup['status'],
            firstSeen,
            lastSeen,
            occurrences,
            app: row.app ?? null,
            release: row.release ?? null,
            regression: row.regression === 'true',
            ignored: ignoreList.set.has(row.fingerprint),
          })
        }
      }

      const everyGroup = Array.from(groups.values())
      const visible = params.showIgnored ? everyGroup : everyGroup.filter((g) => !g.ignored)
      const all = visible.sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0))
      const total = all.length
      const start = (page - 1) * pageSize
      return {
        groups: all.slice(start, start + pageSize),
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        ignoredHidden: everyGroup.length - visible.length,
        ...(ignoreList.ok ? {} : { ignoreListUnavailable: true }),
      }
    } catch (err) {
      await this.reportFailure('admin.system.error_groups', 'System error groups could not be loaded', err)
      return { groups: [], total: 0, page, pageSize, totalPages: 1, failed: true }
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
   * Update the status of system error rows matching a fingerprint.
   *
   * `updated_at` is deliberately left alone: it is the incident's last-seen time,
   * which drives the dedup window and the Errors tab, and acknowledging an error is
   * not an occurrence of it.
   */
  public static async updateErrorGroupStatus(fingerprint: string, newStatus: 'new' | 'acknowledged' | 'resolved'): Promise<{ success: boolean; updatedCount: number }> {
    const supabase = createServiceRoleClient()
    try {
      const { data, error } = await supabase
        .from('system_errors')
        .update({ status: newStatus })
        .eq('fingerprint', fingerprint)
        .select('id')

      if (error) {
        // Fallback: try matching on id
        const { data: idData, error: idError } = await supabase
          .from('system_errors')
          .update({ status: newStatus })
          .eq('id', fingerprint)
          .select('id')

        if (idError) throw new Error(idError.message)
        return { success: true, updatedCount: idData?.length || 0 }
      }

      return { success: true, updatedCount: data?.length || 0 }
    } catch (err) {
      console.error('[SystemService] updateErrorGroupStatus failed:', err)
      throw err
    }
  }

  /**
   * Paginated audit log from `admin_audit_logs` with admin/action/target/date
   * filters. Queries persisted administrative actions recorded via `logAdminAction`.
   */
  public static async getAuditLog(params: {
    admin?: string
    action?: string
    target?: string
    from?: string
    to?: string
    page?: number
    pageSize?: number
    cursor?: string
  }): Promise<AdminAuditLogResult> {
    const supabase = createServiceRoleClient()
    const page = Math.max(1, Number(params.page) || 1)
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 25))
    const admin = params.admin?.trim() || null
    const action = params.action?.trim() || null
    const target = params.target?.trim() || null
    const from = params.from || null
    const to = params.to || null
    const cursor = params.cursor?.trim() || null

    try {
      let query = supabase
        .from('admin_audit_logs')
        .select('id, admin_user_id, admin_email, action, target_resource, target_id, metadata, created_at', {
          count: 'exact',
        })
      if (admin) query = query.ilike('admin_email', `%${admin}%`)
      if (action) query = query.ilike('action', `%${action}%`)
      if (target) {
        // Sanitize target for PostgREST filter syntax to prevent injection.
        // Escape single quotes and percent signs used in ILIKE patterns.
        const sanitized = target.replace(/'/g, "''").replace(/%/g, '\\%')
        query = query.or(`target_resource.ilike.%${sanitized}%,target_id.ilike.%${sanitized}%`)
      }
      if (from) {
        // Handle ISO string or bare YYYY-MM-DD date safely
        const fromIso = from.includes('T') ? from : `${from}T00:00:00.000Z`
        query = query.gte('created_at', fromIso)
      }
      if (to) {
        const toIso = to.includes('T') ? to : `${to}T23:59:59.999Z`
        query = query.lte('created_at', toIso)
      }

      // Stable deterministic ordering with unique ID tie-breaker
      query = query.order('created_at', { ascending: false }).order('id', { ascending: false })

      let isKeyset = false
      if (cursor) {
        try {
          const decoded = Buffer.from(cursor, 'base64').toString('utf-8')
          const [cursorTs, cursorId] = decoded.split('|')
          if (cursorTs && cursorId) {
            query = query.or(`created_at.lt.${cursorTs},and(created_at.eq.${cursorTs},id.lt.${cursorId})`)
            query = query.limit(pageSize + 1)
            isKeyset = true
          }
        } catch {
          // If cursor decoding fails, fallback to page-based pagination
        }
      }

      if (!isKeyset) {
        query = query.range((page - 1) * pageSize, page * pageSize - 1)
      }

      const { data, count, error } = await query
      if (error) throw new Error(error.message)

      const rawRows = (data || []) as Array<{
        id: string
        admin_user_id: string | null
        admin_email: string
        action: string
        target_resource: string
        target_id: string | null
        metadata: Record<string, unknown> | null
        created_at: string
      }>

      let nextCursor: string | null = null
      let rowsToReturn = rawRows

      if (isKeyset) {
        if (rawRows.length > pageSize) {
          rowsToReturn = rawRows.slice(0, pageSize)
          const lastItem = rowsToReturn[rowsToReturn.length - 1]
          nextCursor = Buffer.from(`${lastItem.created_at}|${lastItem.id}`).toString('base64')
        }
      } else {
        if (rawRows.length === pageSize && count && page * pageSize < count) {
          const lastItem = rawRows[rawRows.length - 1]
          nextCursor = Buffer.from(`${lastItem.created_at}|${lastItem.id}`).toString('base64')
        }
      }

      const entries: AdminAuditEntry[] = rowsToReturn.map((r) => ({
        id: String(r.id),
        adminId: r.admin_user_id ? String(r.admin_user_id) : null,
        adminEmail: String(r.admin_email),
        action: String(r.action),
        targetResource: String(r.target_resource),
        targetId: r.target_id ? String(r.target_id) : null,
        details: r.metadata && typeof r.metadata === 'object' ? r.metadata : null,
        createdAt: String(r.created_at),
      }))

      const total = count || 0
      return {
        entries,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        nextCursor,
      }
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

  private static lastSizeAlertSentAt = 0

  /**
   * Fetches database size in bytes using the get_database_size_bytes RPC,
   * with fallback to null if the RPC is unapplied or fails.
   */
  public static async getDatabaseSizeBytes(
    supabase: ReturnType<typeof createServiceRoleClient>
  ): Promise<number | null> {
    try {
      const { data, error } = await supabase.rpc('get_database_size_bytes')
      if (error || typeof data !== 'number') return null

      const sizeBytes = Number(data)
      const MAX_FREE_TIER_BYTES = 500 * 1024 * 1024
      const THRESHOLD_BYTES = 0.7 * MAX_FREE_TIER_BYTES

      if (sizeBytes >= THRESHOLD_BYTES) {
        await this.maybeSendDatabaseSizeAlert(sizeBytes, MAX_FREE_TIER_BYTES)
      }

      return sizeBytes
    } catch {
      return null
    }
  }

  private static async maybeSendDatabaseSizeAlert(sizeBytes: number, maxBytes: number): Promise<void> {
    const now = Date.now()
    const ONE_DAY_MS = 24 * 60 * 60 * 1000
    if (now - this.lastSizeAlertSentAt < ONE_DAY_MS) {
      return
    }

    this.lastSizeAlertSentAt = now
    const usedMb = (sizeBytes / (1024 * 1024)).toFixed(1)
    const pct = ((sizeBytes / maxBytes) * 100).toFixed(1)

    try {
      const { deliverOutOfBandAlert } = await import('@/lib/monitoring/out-of-band-alert')
      await deliverOutOfBandAlert({
        incidentId: `db-size-alert-${now}`,
        severity: 'critical',
        kind: 'db_size_threshold',
        domain: 'db',
        operation: 'system.database_size_monitor',
        message: `Database storage at ${usedMb} MB (${pct}% of 500 MB free tier limit). Cleanup or tier upgrade required.`,
        nextAction: 'Run retention cleanup or upgrade database plan',
        fingerprint: 'db-size-70-percent-alert',
      })
    } catch (alertErr) {
      console.warn('[SystemService] Failed to send database size alert:', alertErr)
    }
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
      const { data } = await supabase.auth.admin.listUsers({ perPage: 1 })
      return Boolean(data?.users)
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

      const [recentErrors, weekErrors, recentSpikeErrors] = await Promise.all([
        supabase
          .from('system_errors')
          .select('id, timestamp, severity, operation, message, details')
          .eq('category', 'auth')
          .gte('timestamp', oneDayAgo)
          .order('timestamp', { ascending: false }),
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
      const queryError = recentErrors.error || weekErrors.error || recentSpikeErrors.error
      if (queryError) throw new Error(queryError.message || 'auth telemetry query failed')

      const rows = (recentErrors.data || []) as unknown as Array<{
        id: string
        timestamp: string
        severity: string
        operation: string
        message: string
        details?: Record<string, unknown>
      }>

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
        failures7d: weekErrors.count || rows.length,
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

  /** Recent `system_errors` rows for a set of categories (service detail). */
  private static async fetchRecentErrors(
    supabase: ReturnType<typeof createServiceRoleClient>,
    categories: string[],
    limit: number
  ): Promise<AdminSystemRecentError[]> {
    try {
      const { data, error } = await supabase
        .from('system_errors')
        .select('id, timestamp, severity, operation, message')
        .in('category', categories)
        .order('timestamp', { ascending: false })
        .limit(limit)
      if (error) throw new Error(error.message)
      return ((data || []) as unknown as Array<{
        id: string
        timestamp: string
        severity: string
        operation: string
        message: string
      }>).map((r) => ({
        id: String(r.id),
        timestamp: String(r.timestamp),
        severity: String(r.severity),
        operation: String(r.operation),
        message: String(r.message),
      }))
    } catch {
      return []
    }
  }

  /** External platform integration status from environment key presence and live health. */
  private static getIntegrationStatus(dbHealthy: boolean) {
    const hasResendKey = Boolean(process.env.RESEND_API_KEY)
    // Admin split: run-now calls the learner site's cron routes, which needs both values.
    const hasCronSecret = Boolean(process.env.CRON_SECRET) && Boolean(process.env.LEARNER_SITE_URL)
    const hasVercelToken = Boolean(process.env.VERCEL_API_TOKEN)
    const hasSupabaseMgmt = Boolean(process.env.SUPABASE_MANAGEMENT_API_KEY)

    return [
      {
        id: 'database',
        name: 'Supabase PostgreSQL Database',
        description: dbHealthy
          ? 'Live SQL ping latency query'
          : 'Database unreachable — live ping failed',
        configured: true,
        monitored: true,
        healthy: dbHealthy,
      },
      {
        id: 'resend',
        name: 'Resend Transactional Email REST API',
        description: hasResendKey
          ? 'RESEND_API_KEY present — outbound error logger instrumented'
          : 'Requires RESEND_API_KEY in environment',
        configured: hasResendKey,
        monitored: false,
        healthy: hasResendKey,
      },
      {
        id: 'cron',
        name: 'GitHub Actions Cron Scheduler',
        description: hasCronSecret
          ? 'CRON_SECRET and LEARNER_SITE_URL present: run-now can call the learner cron routes'
          : 'Requires CRON_SECRET and LEARNER_SITE_URL in the admin environment',
        configured: hasCronSecret,
        monitored: false,
        healthy: hasCronSecret,
      },
      {
        id: 'vercel',
        name: 'Vercel Deployment Platform',
        description: hasVercelToken
          ? 'VERCEL_API_TOKEN present'
          : 'Requires VERCEL_API_TOKEN for Vercel REST telemetry',
        configured: hasVercelToken,
        monitored: false,
        healthy: hasVercelToken,
      },
      {
        id: 'supabase-mgmt',
        name: 'Supabase Management API',
        description: hasSupabaseMgmt
          ? 'SUPABASE_MANAGEMENT_API_KEY present'
          : 'Requires SUPABASE_MANAGEMENT_API_KEY',
        configured: hasSupabaseMgmt,
        monitored: false,
        healthy: hasSupabaseMgmt,
      },
    ]
  }
}