import { describeDbError } from '@/lib/monitoring/db-error'

import type { StandardFeatureFlagKey, FeatureFlagRecord } from './types'

/**
 * Default feature flag values for Prodily Notification Platform.
 *
 * Communication strategy:
 * - In-App Notifications = Primary channel for all learning events
 * - Email = Secondary, restricted to Auth/Security + Major Milestones + Weekly Recap + Admin broadcasts
 * - Daily reminder emails are NOT supported (learner respect principle)
 * - All product announcement emails are Admin-initiated only (no automatic broadcasts)
 * - Scheduler: GitHub Actions (not Vercel Cron)
 */
export const DEFAULT_FEATURE_FLAGS: Record<string, boolean> = {
  // Global channel controls
  EMAIL_ENABLED: true,
  IN_APP_NOTIFICATIONS_ENABLED: true,
  QUEUE_PROCESSING_ENABLED: true,

  // Kill switch for the one-time achievement celebration modal (Fellow, certificate,
  // published capstone). Off = nothing is claimed; the notifications stay in the bell.
  ACHIEVEMENT_CELEBRATIONS_ENABLED: true,

  // Scheduled emails
  WEEKLY_RECAP_ENABLED: true,     // Only scheduled learner email — max once/week if meaningful activity

  // Marketing: explicit opt-in only, default OFF
  MARKETING_EMAILS_ENABLED: false,

  // Scheduled background tasks (provider-agnostic)
  SCHEDULER_ENABLED: true,

  // Product Hunt launch bar on the marketing site (prodily.app). The learner app shows it
  // from the launch start time and keeps showing it until this is turned off here.
  PRODUCT_HUNT_BANNER_ENABLED: true,
}

/** How long a hydrated snapshot is trusted before the next read-through. */
const HYDRATION_TTL_MS = 10_000

/**
 * After a failed hydration, keep serving the last-known-good cache for this long
 * before hitting the database again.
 *
 * Without it, the error path left the snapshot un-fresh and EVERY subsequent gated
 * call (each email send, each queue tick) re-issued the read — so a Supabase gateway
 * timeout added its full latency to every one of them and hammered a database that was
 * already struggling. This is much shorter than the success TTL so an admin kill
 * switch still takes effect within a couple of seconds of the database recovering.
 */
const FAILURE_RETRY_BACKOFF_MS = 2_000

/** In-call retries for a transient read failure, before falling back to cache. */
const LOAD_RETRY_ATTEMPTS = 2
const LOAD_RETRY_DELAY_MS = 150

let flagFailureReportInFlight = false

/**
 * Reports a flag read/write failure.
 *
 * These were previously swallowed entirely, which is the worst place to be quiet: if
 * hydration keeps failing, every instance silently serves DEFAULT_FEATURE_FLAGS and
 * the admin kill switch does nothing, with no signal that anything is wrong.
 */
async function reportFlagFailure(
  operation: string,
  summary: string,
  details: Record<string, unknown>
): Promise<void> {
  // Re-entrancy guard. A critical incident fans out an admin in-app notification,
  // which reads IN_APP_NOTIFICATIONS_ENABLED, which hydrates flags again — so a
  // sustained database outage could otherwise re-enter this path. Incident dedup
  // would eventually break the cycle, but relying on that is timing-dependent.
  if (flagFailureReportInFlight) return
  flagFailureReportInFlight = true

  try {
    const { logErrorReport } = await import('@/lib/monitoring/logger')
    await logErrorReport({
      domain: 'admin',
      kind: 'db_unavailable',
      operation,
      summary,
      nextAction:
        'Feature flags are serving the last-known-good cache (or compiled defaults if never hydrated), so admin toggles may be stale. Check Supabase availability and the system_settings table.',
      details,
    })
  } catch {
    // Never let instrumentation break flag resolution.
  } finally {
    flagFailureReportInFlight = false
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class FeatureFlagService {
  private inMemoryCache: Map<string, FeatureFlagRecord> = new Map()
  /**
   * The compiled baseline this instance was built with (constructor flags, or
   * DEFAULT_FEATURE_FLAGS). A successful hydration rebuilds the cache from this
   * baseline overlaid with the persisted row, so it is the floor every snapshot
   * starts from.
   */
  private readonly baseFlags: Record<string, boolean>
  /** Epoch ms of the last successful DB hydration; 0 means never hydrated. */
  private hydratedAt = 0
  /**
   * Epoch ms of the most recent SUCCESSFUL hydration, ever. Distinct from
   * `hydratedAt`, which the success TTL advances: this one only moves on a real read,
   * so the reported staleness age is honest during an outage.
   */
  private lastGoodHydrationAt = 0
  /** While `now < failureBackoffUntil`, serve cache without re-hitting a failing DB. */
  private failureBackoffUntil = 0
  /** In-flight hydration, so concurrent callers share one query. */
  private hydrationPromise: Promise<void> | null = null

  constructor(initialFlags?: Record<string, boolean>) {
    this.baseFlags = { ...(initialFlags || DEFAULT_FEATURE_FLAGS) }
    for (const [key, enabled] of Object.entries(this.baseFlags)) {
      this.inMemoryCache.set(key, {
        key,
        enabled,
        updatedAt: new Date().toISOString(),
      })
    }
  }

  /**
   * Looks up the state of a feature flag with a default fallback.
   */
  public isEnabled(key: StandardFeatureFlagKey | string, defaultValue?: boolean): boolean {
    const flag = this.inMemoryCache.get(key)
    if (flag !== undefined) {
      return flag.enabled
    }
    if (defaultValue !== undefined) {
      return defaultValue
    }
    return DEFAULT_FEATURE_FLAGS[key] ?? true
  }

  /**
   * Reads the persisted flag set from `system_settings.feature_flags`, refreshing the
   * in-memory cache when the current snapshot is older than the TTL.
   *
   * This is what makes a flag toggle actually take effect. Each serverless instance
   * used to start from `DEFAULT_FEATURE_FLAGS` and never read the database, so an
   * admin disabling EMAIL_ENABLED only mutated the memory of whichever instance served
   * that request — the cron instance running the queue kept the default `true` and
   * kept sending. There was no working kill switch.
   *
   * Failures leave the current cache in place and do NOT mark the snapshot fresh, so
   * the next call retries rather than pinning stale values.
   */
  public async ensureHydrated(force = false): Promise<void> {
    const now = Date.now()
    if (!force) {
      // A fresh successful snapshot is trusted for the full TTL.
      if (now - this.hydratedAt < HYDRATION_TTL_MS) return
      // A recent failure: keep serving last-known-good for a short backoff instead of
      // re-hitting a failing database on this (and every other) gated call.
      if (now < this.failureBackoffUntil) return
    }
    if (this.hydrationPromise) return this.hydrationPromise

    this.hydrationPromise = this.loadFromDatabase().finally(() => {
      this.hydrationPromise = null
    })
    return this.hydrationPromise
  }

  private async loadFromDatabase(): Promise<void> {
    let lastError: unknown = null

    // A short in-call retry absorbs a transient blip (a single dropped connection or
    // gateway hiccup) without giving up on the read and dropping to cached values.
    for (let attempt = 0; attempt < LOAD_RETRY_ATTEMPTS; attempt++) {
      try {
        const { createServiceRoleClient } = await import('../../supabase')
        const supabase = createServiceRoleClient()
        const { data, error } = await supabase
          .from('system_settings')
          .select('value')
          .eq('key', 'feature_flags')
          .maybeSingle()

        if (error) throw error

        const value = (data as { value?: unknown } | null)?.value
        const persisted =
          value && typeof value === 'object' && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : {}
        this.rebuildCache(persisted)
        // A row that is absent or empty is a legitimate "no overrides" answer, so the
        // baseline stands and the snapshot still counts as fresh. Clear any backoff.
        const now = Date.now()
        this.hydratedAt = now
        this.lastGoodHydrationAt = now
        this.failureBackoffUntil = 0
        return
      } catch (err) {
        lastError = err
        if (attempt < LOAD_RETRY_ATTEMPTS - 1) await sleep(LOAD_RETRY_DELAY_MS)
      }
    }

    // Every attempt failed. Keep serving the current cache (last-known-good, or the
    // compiled defaults if we have never hydrated) and back off before the next try,
    // so a sustained outage does not add DB latency to every gated call. Report it —
    // a flag read that never succeeds means the kill switch may be silently stale.
    this.failureBackoffUntil = Date.now() + FAILURE_RETRY_BACKOFF_MS
    const described = describeDbError(lastError)
    await reportFlagFailure('config.flag_hydrate', 'Feature flags could not be read from the database', {
      ...described,
      attempts: LOAD_RETRY_ATTEMPTS,
      everHydrated: this.lastGoodHydrationAt > 0,
      staleForMs: this.lastGoodHydrationAt > 0 ? Date.now() - this.lastGoodHydrationAt : null,
      servingCompiledDefaults: this.lastGoodHydrationAt === 0,
    })
  }

  /**
   * Replaces the cache with the baseline overlaid by the persisted row.
   *
   * Hydration is authoritative rather than a merge. A merge never evicted anything,
   * so a warm instance that had read a key before it was removed from the row (for
   * example a retired flag dropped by a migration) kept it in memory, and the next
   * admin toggle wrote the whole cache back through `persistToDatabase`, restoring
   * the removed key. Rebuilding means the cache, and therefore every later write,
   * only ever holds baseline keys plus keys the database currently has.
   */
  private rebuildCache(persisted: Record<string, unknown>): void {
    const previous = this.inMemoryCache
    const updatedAt = new Date().toISOString()
    const next = new Map<string, FeatureFlagRecord>()
    const merged: Record<string, boolean> = { ...this.baseFlags }
    for (const [key, enabled] of Object.entries(persisted)) {
      merged[key] = Boolean(enabled)
    }
    for (const [key, enabled] of Object.entries(merged)) {
      const prior = previous.get(key)
      next.set(key, {
        key,
        description: prior?.description,
        enabled,
        updatedAt: prior && prior.enabled === enabled ? prior.updatedAt : updatedAt,
      })
    }
    this.inMemoryCache = next
  }

  /**
   * Hydrate-then-read. Prefer this over `isEnabled()` anywhere the answer gates real
   * behavior (sending mail, processing the queue) rather than just rendering a value.
   */
  public async isEnabledAsync(key: StandardFeatureFlagKey | string, defaultValue?: boolean): Promise<boolean> {
    await this.ensureHydrated()
    return this.isEnabled(key, defaultValue)
  }

  /**
   * Sets a flag and persists it, hydrating first so the write merges onto the current
   * persisted set instead of overwriting it with this instance's stale defaults.
   */
  public async setFlag(
    key: StandardFeatureFlagKey | string,
    enabled: boolean,
    description?: string
  ): Promise<FeatureFlagRecord> {
    await this.ensureHydrated(true)
    const record: FeatureFlagRecord = {
      key,
      description: description || this.inMemoryCache.get(key)?.description,
      enabled,
      updatedAt: new Date().toISOString(),
    }
    this.inMemoryCache.set(key, record)
    await this.persistToDatabase()
    this.hydratedAt = Date.now()
    return record
  }

  /**
   * Enables a feature flag in runtime state and persists to system_settings.
   *
   * Synchronous legacy entry point — prefer `setFlag()`, which merges onto the
   * persisted set before writing.
   */
  public enable(key: StandardFeatureFlagKey | string, description?: string): FeatureFlagRecord {
    const record: FeatureFlagRecord = {
      key,
      description: description || this.inMemoryCache.get(key)?.description,
      enabled: true,
      updatedAt: new Date().toISOString(),
    }
    this.inMemoryCache.set(key, record)
    this.persistToDatabase().catch((err) => console.warn('[FeatureFlagService] Non-fatal DB persist warning:', err))
    return record
  }

  /**
   * Disables a feature flag in runtime state and persists to system_settings.
   *
   * Synchronous legacy entry point — prefer `setFlag()`.
   */
  public disable(key: StandardFeatureFlagKey | string, description?: string): FeatureFlagRecord {
    const record: FeatureFlagRecord = {
      key,
      description: description || this.inMemoryCache.get(key)?.description,
      enabled: false,
      updatedAt: new Date().toISOString(),
    }
    this.inMemoryCache.set(key, record)
    this.persistToDatabase().catch((err) => console.warn('[FeatureFlagService] Non-fatal DB persist warning:', err))
    return record
  }

  /**
   * Returns all active feature flags.
   */
  public getAll(): FeatureFlagRecord[] {
    return Array.from(this.inMemoryCache.values())
  }

  /**
   * Persists active feature flags to system_settings in Supabase.
   */
  private async persistToDatabase(): Promise<void> {
    try {
      const { createServiceRoleClient } = await import('../../supabase')
      const supabase = createServiceRoleClient()
      const flagsObj: Record<string, boolean> = {}
      for (const [k, v] of this.inMemoryCache.entries()) {
        flagsObj[k] = v.enabled
      }
      type DBChain = { upsert: (row: unknown) => Promise<{ error: unknown }> }
      await (supabase.from('system_settings') as unknown as DBChain).upsert({
        key: 'feature_flags',
        value: flagsObj,
        updated_at: new Date().toISOString(),
      })
    } catch (err) {
      // Graceful fallback for offline / test environments.
      await reportFlagFailure(
        'config.flag_persist',
        'Feature flag change could not be persisted',
        { ...describeDbError(err) }
      )
    }
  }

  /**
   * Hydrates memory cache with records from persistent storage.
   */
  public hydrate(records: FeatureFlagRecord[]): void {
    for (const r of records) {
      this.inMemoryCache.set(r.key, r)
    }
  }
}

export const globalFeatureFlagService = new FeatureFlagService()
