import { revalidateTag, unstable_cache } from 'next/cache'
import { createServiceRoleClient } from '../supabase'
import { revalidateLearner } from '../learner-revalidate'
import type {
  ProductSettings,
  LearningSettings,
  EmailSettings,
  NotificationSettings,
  OnboardingSettings,
  SettingsSectionKey,
} from './types'
import { PublicError } from '../errors/public-error'
import { listFeatureFlags, type AdminFeatureFlag } from './feature-flags'
import { readSettingsRow, writeSettingsRow } from './settings-row'
import {
  isOvertaken,
  UNUSED_SETTING_KEYS,
  type EditableSettingsSection,
  type LoadedSettings,
  type SettingsExpectation,
} from './settings-schema'
import { normalizeReferralRewardXp, REFERRAL_REWARD_XP } from '../referral/reward'
import {
  XP_SETTINGS_VERSION,
  XP_VALUES,
  getRuntimeXpValues,
  invalidateRuntimeXpCache,
  readRuntimeXpValuesStrict,
  type XpValuesConfig,
} from '../xp/xp'

/** What the send queue enforces when no daily limit is stored (EmailAutomationsService.getState). */
const UNSET_DAILY_SEND_LIMIT = 100

/** Upper bound for any admin XP setting; anything above keeps the current value. */
const MAX_XP_SETTING = 10_000

/**
 * Settings Service (Phase 8).
 *
 * Manages platform configuration stored in `system_settings` table.
 * Each section is a separate JSONB row keyed by section name.
 * Follows the same pattern as FeatureFlagService for persistence.
 */

const SETTINGS_KEYS: Record<SettingsSectionKey, string> = {
  product: 'product_settings',
  learning: 'learning_settings',
  email: 'email_settings',
  notifications: 'notification_settings',
  'feature-flags': 'feature_flags',
  onboarding: 'onboarding_settings',
}

// Default values for each section (used when no DB record exists)
const DEFAULT_PRODUCT_SETTINGS: ProductSettings = {
  siteName: 'Prodily',
  siteDescription: 'Product Management Academy',
  contactEmail: 'support@prodily.app',
  maintenanceMode: false,
  allowSignups: true,
  requireEmailVerification: false, // Owner decision: verification stays off.
  sessionTimeoutMinutes: 10080, // 7 days
}

/** Admin XP fields from runtime XP values (the inverse of resolveXpValues in lib/xp/xp.ts). */
export function xpFieldsFromRuntime(xp: XpValuesConfig): Pick<
  LearningSettings,
  | 'xpPerLessonComplete'
  | 'xpPerQuizPass'
  | 'xpPerFlashcardReview'
  | 'xpPerReflection'
  | 'xpReferralReward'
  | 'xpQuizPerfectBonus'
  | 'xpPerCapstoneSubmitted'
  | 'xpStreakBaseReward'
> {
  return {
    xpPerLessonComplete: xp.THEORY_READ,
    xpPerQuizPass: xp.QUIZ_CORRECT,
    xpPerFlashcardReview: xp.FLASHCARD_REVIEW,
    xpPerReflection: xp.REFLECTION_SUBMITTED,
    xpReferralReward: xp.REFERRAL_ACTIVATION,
    xpQuizPerfectBonus: xp.QUIZ_PERFECT_BONUS,
    xpPerCapstoneSubmitted: xp.CAPSTONE_SUBMITTED,
    xpStreakBaseReward: xp.DAILY_STREAK_BASE,
  }
}

/**
 * The XP fields the runtime reads from the admin record only once it is versioned (lib/xp/xp.ts).
 * The referral reward is not one of them: it was always read from this record, on any build.
 */
const VERSION_GATED_XP_FIELDS = [
  'xpPerLessonComplete',
  'xpPerQuizPass',
  'xpPerFlashcardReview',
  'xpPerReflection',
  'xpQuizPerfectBonus',
  'xpPerCapstoneSubmitted',
  'xpStreakBaseReward',
] as const satisfies ReadonlyArray<keyof LearningSettings>

// XP defaults ARE the live defaults (XP_VALUES): saving the form unchanged changes nobody's XP.
// (They used to be 50/100/10/25, which never applied because the runtime read another key.)
export const DEFAULT_LEARNING_SETTINGS: LearningSettings = {
  ...xpFieldsFromRuntime(XP_VALUES),
  xpReferralReward: REFERRAL_REWARD_XP,
  streakFreezeEnabled: true,
  streakFreezeCostXp: 500,
  certificateAutoIssue: true,
  certificateExpiryDays: null,
  lessonCompletionRequiredForProgress: true,
  quizPassThreshold: 70,
}

const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  fromName: 'Prodily',
  fromEmail: 'noreply@prodily.app',
  replyToEmail: 'support@prodily.app',
  dailySendLimit: 1000,
  hourlySendLimit: 100,
  resendApiKeyConfigured: false, // Will be overridden by env check
  retryFailedEmails: true,
  maxRetryAttempts: 3,
  retryDelayMinutes: 30,
}

const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  dailyReminderEnabled: false,
  dailyReminderTime: '09:00',
  inactivityReminderDays: 7,
  weeklyRecapEnabled: true,
  weeklyRecapDay: 1, // Monday
  weeklyRecapTime: '09:00',
  defaultInAppEnabled: true,
  defaultEmailEnabled: false,
}

import {
  DEFAULT_GOAL_OPTIONS,
  DEFAULT_EXPERIENCE_OPTIONS,
} from './onboarding-defaults'

// Moved to `./onboarding-defaults` (client-safe) and re-exported so existing
// server call sites are unchanged. A browser consumer must import them from
// that module directly — importing them from here pulls this service, the
// service-role client and the system_settings query code into the bundle.
// `DEFAULT_TOPIC_OPTIONS` / `DEFAULT_PREFERENCE_OPTIONS` are the reference taxonomy
// for existing learners' onboarding attributes (Phase 4C); they are no longer part
// of the live single-screen onboarding config but remain re-exported for consumers
// such as `lib/personalization/path-resolver.ts`.
export {
  DEFAULT_GOAL_OPTIONS,
  DEFAULT_EXPERIENCE_OPTIONS,
  DEFAULT_TOPIC_OPTIONS,
  DEFAULT_PREFERENCE_OPTIONS,
} from './onboarding-defaults'


// Phase 4C: the live onboarding is a single screen collecting goal + experience only,
// so the configurable settings model exposes exactly those two option groups.
const DEFAULT_ONBOARDING_SETTINGS: OnboardingSettings = {
  enabled: true,
  fieldOptions: {
    goal: DEFAULT_GOAL_OPTIONS,
    experience_level: DEFAULT_EXPERIENCE_OPTIONS,
  },
}

function getDefaultSettings<T>(section: SettingsSectionKey): T {
  switch (section) {
    case 'product':
      return DEFAULT_PRODUCT_SETTINGS as T
    case 'learning':
      return DEFAULT_LEARNING_SETTINGS as T
    case 'email':
      return DEFAULT_EMAIL_SETTINGS as T
    case 'notifications':
      return DEFAULT_NOTIFICATION_SETTINGS as T
    case 'onboarding':
      return DEFAULT_ONBOARDING_SETTINGS as T
    case 'feature-flags':
      return [] as T
    default:
      return {} as T
  }
}

/**
 * Cache tag of every settings section in the Next data cache (perf plan item 19). A save calls
 * `revalidateTag(SYSTEM_SETTINGS_TAG, 'max')`, which reaches every server instance.
 */
export const SYSTEM_SETTINGS_TAG = 'system_settings'

/** How long a cached section is served before Next re-reads it, in seconds. */
export const SYSTEM_SETTINGS_REVALIDATE_SECONDS = 60

/**
 * unstable_cache needs Next's incremental cache. Outside a request, route handler or render (the
 * proxy may be one such place, and scripts and some test harnesses are) it throws this invariant
 * before running the function, and the section is then read directly.
 */
function isMissingIncrementalCache(error: unknown): boolean {
  return error instanceof Error && error.message.includes('incrementalCache missing')
}

/** A settings section could not be read. Not the same as "no record yet", which reads as the defaults. */
export class SettingsReadError extends Error {
  constructor(public readonly section: SettingsSectionKey) {
    super(`The current ${section} settings could not be read, so nothing was changed. Try again in a minute.`)
    this.name = 'SettingsReadError'
  }
}

/**
 * `strict` is for the admin settings screen and the update functions: a failed read throws
 * SettingsReadError instead of returning defaults, which a save would then write over the real
 * record. Runtime readers leave it off and keep getting defaults when the database is unreachable.
 */
export interface SettingsReadOptions {
  strict?: boolean
}

const STRICT: SettingsReadOptions = { strict: true }

/** A save that finds a newer version of the section reads it, and tries once more. */
const WRITE_ATTEMPTS = 2

interface EditableSettings {
  product: ProductSettings
  learning: LearningSettings
  email: EmailSettings
  notifications: NotificationSettings
  onboarding: OnboardingSettings
}

/** A finished save. `before` is what it replaced, which can be newer than what the form showed. */
export interface SavedSettings<T extends object> extends LoadedSettings<T> {
  before: T
}

/** What the admin settings screen loads: every section, and which of them could not be read. */
export interface AdminWorkspaceSettings {
  data: {
    product: ProductSettings
    learning: LearningSettings
    email: EmailSettings
    notifications: NotificationSettings
    onboarding: OnboardingSettings
    'feature-flags': AdminFeatureFlag[]
  }
  /** Sections whose `data` is placeholder defaults: never show them as an editable form. */
  failedSections: SettingsSectionKey[]
  /** Per section, the stored settings that nothing reads. Changing one has no effect. */
  unusedKeys: typeof UNUSED_SETTING_KEYS
}

export class SettingsService {
  /**
   * Short per-instance layer in front of the shared data cache.
   *
   * The proxy reads the product settings on every learner request, and the data cache is a network
   * round trip on a serverless host, so a few seconds in memory still pays for itself. Kept short
   * because revalidateTag cannot reach another instance's memory: this TTL is how long a save can
   * take to reach the proxy on other instances. The saving instance clears its own at once.
   */
  private static sectionCache = new Map<string, { value: unknown; timestamp: number }>()
  private static readonly MEMORY_TTL_MS = 10_000

  /** One section from the database, merged over its defaults, and its version. Throws on a read error. */
  private static async readStored<T extends object>(section: SettingsSectionKey): Promise<LoadedSettings<T>> {
    const { value, updatedAt } = await readSettingsRow(SETTINGS_KEYS[section])
    const defaults = getDefaultSettings<T>(section)
    // Merge with defaults to ensure all keys exist
    return { data: value && typeof value === 'object' ? { ...defaults, ...(value as T) } : defaults, updatedAt }
  }

  private static async readStoredStrict<T extends object>(section: SettingsSectionKey): Promise<LoadedSettings<T>> {
    try {
      return await this.readStored<T>(section)
    } catch (err) {
      console.warn(`[SettingsService] ${section} settings could not be read:`, err)
      throw new SettingsReadError(section)
    }
  }

  /**
   * One section through the shared data cache (tag `system_settings`, 60 seconds), so every
   * instance sees a save as soon as it is made instead of after its own in-memory TTL.
   * A failed read throws, and unstable_cache never stores a rejection, so defaults standing in
   * for an outage are never cached. Values are plain JSON objects, safe for the data cache.
   */
  private static async readSectionShared<T extends object>(section: SettingsSectionKey): Promise<T> {
    const read = async () => (await SettingsService.readStored<T>(section)).data
    try {
      return await unstable_cache(read, ['system-settings', 'v1', section], {
        tags: [SYSTEM_SETTINGS_TAG],
        revalidate: SYSTEM_SETTINGS_REVALIDATE_SECONDS,
      })()
    } catch (error) {
      if (!isMissingIncrementalCache(error)) throw error
      return read()
    }
  }

  /**
   * Generic fetch for a settings section.
   *
   * Runtime reads go memory (10s) -> shared data cache (tag `system_settings`) -> database, and
   * get the defaults (uncached) when the read fails.
   *
   * `strict` reads (the admin screen and the update functions' read-modify-write) skip both
   * caches and read the database: right after a save the shared entry is only marked stale, and a
   * stale read there would show the admin the old values or write them back over the new ones.
   * A failed strict read throws SettingsReadError.
   */
  private static async getSettings<T extends object>(
    section: SettingsSectionKey,
    { strict = false }: SettingsReadOptions = {}
  ): Promise<T> {
    if (strict) return (await this.readStoredStrict<T>(section)).data

    const now = Date.now()
    const cached = this.sectionCache.get(section)
    if (cached && now - cached.timestamp < this.MEMORY_TTL_MS) {
      return cached.value as T
    }

    try {
      const result = await this.readSectionShared<T>(section)
      this.sectionCache.set(section, { value: result, timestamp: now })
      return result
    } catch (err) {
      console.warn(`[SettingsService] getSettings(${section}) failed:`, err)
      return getDefaultSettings<T>(section)
    }
  }

  /** Adds what a stored section does not say by itself: live XP values, the enforced daily limit. */
  private static async completeSection<S extends EditableSettingsSection>(
    section: S,
    stored: EditableSettings[S],
    options: SettingsReadOptions
  ): Promise<EditableSettings[S]> {
    const complete: { [K in EditableSettingsSection]: (settings: EditableSettings[K]) => Promise<EditableSettings[K]> } = {
      product: async (settings) => settings,
      learning: (settings) => this.completeLearningSettings(settings, options),
      email: (settings) => this.completeEmailSettings(settings, options),
      notifications: async (settings) => settings,
      onboarding: async (settings) => this.completeOnboardingSettings(settings),
    }
    return complete[section](stored)
  }

  /** A section as the admin form shows it, straight from the database, with its version. */
  public static async loadSection<S extends EditableSettingsSection>(
    section: S
  ): Promise<LoadedSettings<EditableSettings[S]>> {
    const { data, updatedAt } = await this.readStoredStrict<EditableSettings[S]>(section)
    return { data: await this.completeSection(section, data, STRICT), updatedAt }
  }

  /**
   * Applies `merge` to the section as it is now and saves the result over exactly that version, so
   * two saves at the same moment are both kept. Throws a 409 when `change` would undo what another
   * admin saved since the form was loaded, or when the section keeps changing.
   */
  private static async saveSection<S extends EditableSettingsSection>(
    section: S,
    change: Partial<EditableSettings[S]>,
    expected: SettingsExpectation,
    merge: (current: EditableSettings[S]) => EditableSettings[S]
  ): Promise<SavedSettings<EditableSettings[S]>> {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
      const current = await this.loadSection(section)
      if (isOvertaken(current, change, expected)) break
      const data = merge(current.data)
      const updatedAt = await this.writeSection(section, data, current.updatedAt)
      if (updatedAt) return { before: current.data, data, updatedAt }
    }
    throw new PublicError(
      'Someone else changed these settings while you were editing, so your changes were not saved. Reload the page and make them again.',
      { status: 409, code: 'CONFLICT' }
    )
  }

  /** Returns the new version, or null when someone else saved after `version` was read. */
  private static async writeSection(
    section: EditableSettingsSection,
    value: object,
    version: string | null
  ): Promise<string | null> {
    try {
      const updatedAt = await writeSettingsRow(SETTINGS_KEYS[section], value, version)
      if (updatedAt) SettingsService.invalidateCache()
      return updatedAt
    } catch (err) {
      console.warn(`[SettingsService] ${section} settings could not be saved:`, err)
      throw new Error(`Failed to save ${section} settings. Try again in a minute.`)
    }
  }

  // ─── Settings Cache & Helpers ─────────────────────────────────────────────

  /**
   * Fast, resilient server-side check for email verification requirement. Off unless an admin
   * has switched it on: it must not turn itself on when the settings cannot be read.
   */
  public static async isEmailVerificationRequired(): Promise<boolean> {
    try {
      const product = await this.getProductSettings()
      return product.requireEmailVerification === true
    } catch {
      return false
    }
  }

  /**
   * Drops this app's settings caches after a save (or in unit tests): this instance's in-memory
   * layer at once, and the shared data-cache entries on every instance through the
   * `system_settings` tag. The learner site has its own copy, see `purgeLearnerCache`.
   *
   * `'max'` marks the entries stale: the next read anywhere still gets the old value once while
   * the refresh runs, and every read after it the new one. Best-effort: revalidateTag throws
   * outside a request scope (unit tests, scripts), and a failed purge must never fail a save that
   * already succeeded. Other instances' in-memory layers expire within MEMORY_TTL_MS.
   */
  public static invalidateCache(): void {
    this.sectionCache.clear()
    try {
      revalidateTag(SYSTEM_SETTINGS_TAG, 'max')
    } catch {
      // Non-fatal, see above.
    }
  }

  /**
   * Tells the learner site to drop its settings cache. Called once, after everything a save writes
   * is stored. False when the site did not confirm: it then picks the change up within
   * SYSTEM_SETTINGS_REVALIDATE_SECONDS on its own.
   */
  public static async purgeLearnerCache(): Promise<boolean> {
    return (await revalidateLearner({ tags: [{ tag: SYSTEM_SETTINGS_TAG }] })) === 'sent'
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  public static async getProductSettings(options: SettingsReadOptions = {}): Promise<ProductSettings> {
    return this.getSettings<ProductSettings>('product', options)
  }

  /**
   * Learning settings as they are in effect. A record not yet saved by the reconciled form
   * (xpSettingsVersion !== 2) never drove runtime XP, so its XP numbers are replaced by the values
   * actually in effect: the admin sees, and a first save keeps, what learners really earn.
   * Every read carries `xpFormVersion`, which the form echoes back on save (see updateLearningSettings).
   */
  public static async getLearningSettings(options: SettingsReadOptions = {}): Promise<LearningSettings> {
    return this.completeLearningSettings(await this.getSettings<LearningSettings>('learning', options), options)
  }

  private static async completeLearningSettings(
    settings: LearningSettings,
    options: SettingsReadOptions
  ): Promise<LearningSettings> {
    if (settings.xpSettingsVersion === XP_SETTINGS_VERSION) {
      return { ...settings, xpFormVersion: XP_SETTINGS_VERSION }
    }
    let live: XpValuesConfig = XP_VALUES
    if (options.strict) {
      // getRuntimeXpValues never fails: on a read error it answers with the last good values or the
      // static defaults. Shown as "live" with a valid xpFormVersion, those would be stamped version
      // 2 by the next save, over whatever the legacy record really holds. So read them for real.
      try {
        live = await readRuntimeXpValuesStrict(createServiceRoleClient())
      } catch (err) {
        console.warn('[SettingsService] getLearningSettings: live XP values could not be read:', err)
        throw new SettingsReadError('learning')
      }
    } else {
      try {
        // The runtime's own 30s cache: this runs on dashboard loads.
        live = await getRuntimeXpValues(createServiceRoleClient())
      } catch {
        // No database client (e.g. env not configured): the static defaults are what is in effect.
      }
    }
    // The referral reward is the exception: the stored value is honoured rather than replaced.
    // Before Growth R5 the referral service paid a constant (50) and this field did not exist;
    // since then it resolves the reward from this record whatever its version. That is safe: an
    // older record has no value (so the default, 50, applies) unless an admin has since set "XP
    // per Referral" on purpose, and an unusable value falls back to 50 at award time
    // (normalizeReferralRewardXp).
    const { xpReferralReward: _referralFromRuntime, ...liveXp } = xpFieldsFromRuntime(live)
    void _referralFromRuntime
    return { ...settings, ...liveXp, xpFormVersion: XP_SETTINGS_VERSION }
  }

  public static async getEmailSettings(options: SettingsReadOptions = {}): Promise<EmailSettings> {
    return this.completeEmailSettings(await this.getSettings<EmailSettings>('email', options), options)
  }

  private static async completeEmailSettings(
    settings: EmailSettings,
    options: SettingsReadOptions
  ): Promise<EmailSettings> {
    // `dailySendLimit` is surfaced from `system_settings.email_daily_send_limit` —
    // the key the queue processor's quota gate actually reads. This section used to
    // persist its own `email_settings.dailySendLimit` that no runtime code consumed,
    // so an admin lowering the limit here changed nothing.
    let effectiveDailyLimit = settings.dailySendLimit
    try {
      const supabase = createServiceRoleClient()
      const { data, error } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', 'email_daily_send_limit')
        .maybeSingle()
      if (error) throw new Error(error.message)
      const limit = Number((data as { value?: { limit?: unknown } } | null)?.value?.limit)
      effectiveDailyLimit = Number.isFinite(limit) && limit > 0 ? limit : UNSET_DAILY_SEND_LIMIT
    } catch {
      // Fall back to the stored section value if the runtime key is unreadable. Not for the admin
      // form: saving it would write that stale number through to the enforced key.
      if (options.strict) throw new SettingsReadError('email')
    }

    return {
      ...settings,
      dailySendLimit: effectiveDailyLimit,
      resendApiKeyConfigured: Boolean(process.env.RESEND_API_KEY),
    }
  }

  public static async getNotificationSettings(options: SettingsReadOptions = {}): Promise<NotificationSettings> {
    return this.getSettings<NotificationSettings>('notifications', options)
  }

  public static async getOnboardingSettings(options: SettingsReadOptions = {}): Promise<OnboardingSettings> {
    return this.completeOnboardingSettings(await this.getSettings<OnboardingSettings>('onboarding', options))
  }

  private static completeOnboardingSettings(settings: OnboardingSettings): OnboardingSettings {
    // Phase 4C: the single-screen onboarding consumes only the goal and experience option
    // lists. Fall back to the defaults when a group is missing or empty. Any legacy option
    // groups still present in stored JSON (e.g. topics / learning_preference from the old
    // 4-step model) are preserved as-is but no longer surfaced by the Admin UI or the wizard.
    const fieldOptions = {
      ...settings.fieldOptions,
      goal:
        settings.fieldOptions?.goal && settings.fieldOptions.goal.length > 0
          ? settings.fieldOptions.goal
          : DEFAULT_GOAL_OPTIONS,
      experience_level:
        settings.fieldOptions?.experience_level && settings.fieldOptions.experience_level.length > 0
          ? settings.fieldOptions.experience_level
          : DEFAULT_EXPERIENCE_OPTIONS,
    }

    return {
      ...settings,
      fieldOptions,
    }
  }

  /** The live flags, always from the database. Throws when they cannot be read. */
  public static async getFeatureFlags(): Promise<AdminFeatureFlag[]> {
    return listFeatureFlags()
  }

  public static async updateProductSettings(
    partial: Partial<ProductSettings>,
    expected: SettingsExpectation = {}
  ): Promise<SavedSettings<ProductSettings>> {
    return this.saveSection('product', partial, expected, (current) => ({ ...current, ...partial }))
  }

  public static async updateLearningSettings(
    partial: Partial<LearningSettings>,
    expected: SettingsExpectation = {}
  ): Promise<SavedSettings<LearningSettings>> {
    const saved = await this.saveSection('learning', partial, expected, (current) =>
      this.mergeLearningSettings(current, partial)
    )
    // This instance picks the change up at once; others within their 30s runtime cache.
    invalidateRuntimeXpCache()
    return { ...saved, data: { ...saved.data, xpFormVersion: XP_SETTINGS_VERSION } }
  }

  private static mergeLearningSettings(
    { xpFormVersion: _currentFormVersion, ...current }: LearningSettings,
    partial: Partial<LearningSettings>
  ): LearningSettings {
    void _currentFormVersion
    // Neither marker is taken from the body: the form version is a per-request proof and is never
    // stored, and the stored version is only ever set below.
    const { xpFormVersion, xpSettingsVersion: _bodySettingsVersion, ...body } = partial
    void _bodySettingsVersion
    // A form loaded before the reconciliation (an admin tab left open across the deploy, or an old
    // instance during a rolling one) still holds the old inert defaults (50/100/10/25) and PATCHes
    // the whole section. Its XP numbers are dropped; the rest of what it sent still saves.
    const fromReconciledForm = xpFormVersion === XP_SETTINGS_VERSION
    if (!fromReconciledForm) {
      for (const field of VERSION_GATED_XP_FIELDS) delete body[field]
    }
    const updated: LearningSettings = { ...current, ...body }
    // Store only values the runtime will actually use: an invalid number keeps the current one
    // instead of being silently replaced by a default at award time.
    const positive = (value: unknown, fallback: number) =>
      typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_XP_SETTING ? value : fallback
    updated.xpPerLessonComplete = positive(updated.xpPerLessonComplete, current.xpPerLessonComplete)
    updated.xpPerQuizPass = positive(updated.xpPerQuizPass, current.xpPerQuizPass)
    updated.xpPerFlashcardReview = positive(updated.xpPerFlashcardReview, current.xpPerFlashcardReview)
    updated.xpPerReflection = positive(updated.xpPerReflection, current.xpPerReflection)
    updated.xpPerCapstoneSubmitted = positive(updated.xpPerCapstoneSubmitted, current.xpPerCapstoneSubmitted)
    updated.xpStreakBaseReward = positive(updated.xpStreakBaseReward, current.xpStreakBaseReward)
    updated.xpQuizPerfectBonus =
      typeof updated.xpQuizPerfectBonus === 'number' &&
      Number.isInteger(updated.xpQuizPerfectBonus) &&
      updated.xpQuizPerfectBonus >= 0 &&
      updated.xpQuizPerfectBonus <= MAX_XP_SETTING
        ? updated.xpQuizPerfectBonus
        : current.xpQuizPerfectBonus
    // Same rule for the referral reward (the default only when the current value is itself unusable).
    updated.xpReferralReward =
      normalizeReferralRewardXp(updated.xpReferralReward) === updated.xpReferralReward
        ? updated.xpReferralReward
        : normalizeReferralRewardXp(current.xpReferralReward)
    // From now on this record drives runtime XP (lib/xp/xp.ts). An older form does not make that
    // switch: the record keeps whichever version it had, so live XP stays exactly as it was.
    if (fromReconciledForm) updated.xpSettingsVersion = XP_SETTINGS_VERSION
    return updated
  }

  public static async updateEmailSettings(
    partial: Partial<EmailSettings>,
    expected: SettingsExpectation = {}
  ): Promise<SavedSettings<EmailSettings>> {
    // Don't allow overwriting read-only field
    const allowed = { ...partial }
    delete (allowed as { resendApiKeyConfigured?: boolean }).resendApiKeyConfigured

    // Write `dailySendLimit` through to the key the send pipeline enforces, so this
    // control and the Communications workspace's daily limit stay one value rather
    // than two that silently diverge.
    const limitVal =
      typeof allowed.dailySendLimit === 'number' && Number.isFinite(allowed.dailySendLimit)
        ? Math.max(10, Math.min(1000, Math.trunc(allowed.dailySendLimit)))
        : null
    if (limitVal !== null) allowed.dailySendLimit = limitVal

    // The section first: if it fails, "Failed to save" is true and the enforced limit is untouched.
    const saved = await this.saveSection('email', allowed, expected, (current) => ({ ...current, ...allowed }))

    if (limitVal !== null) {
      try {
        const supabase = createServiceRoleClient()
        const { error } = await supabase
          .from('system_settings')
          .upsert({ key: 'email_daily_send_limit', value: { limit: limitVal }, updated_at: new Date().toISOString() })
        if (error) throw new Error(error.message)
      } catch (err) {
        // The section is saved but the enforced limit did not change: say exactly that. Reads
        // surface the enforced key, so the form shows the limit still in force after a reload.
        console.warn('[SettingsService] Failed to propagate dailySendLimit to email_daily_send_limit:', err)
        throw new Error(
          'Email settings were saved, but the daily send limit was not applied: the previous limit is still enforced. Save again to retry.'
        )
      }
    }

    return saved
  }

  public static async updateNotificationSettings(
    partial: Partial<NotificationSettings>,
    expected: SettingsExpectation = {}
  ): Promise<SavedSettings<NotificationSettings>> {
    return this.saveSection('notifications', partial, expected, (current) => ({ ...current, ...partial }))
  }

  public static async updateOnboardingSettings(
    partial: Partial<OnboardingSettings>,
    expected: SettingsExpectation = {}
  ): Promise<SavedSettings<OnboardingSettings>> {
    return this.saveSection('onboarding', partial, expected, (current) => ({ ...current, ...partial }))
  }

  /**
   * Get all settings at once.
   */
  public static async getAllSettings(options: SettingsReadOptions = {}): Promise<{
    product: ProductSettings
    learning: LearningSettings
    email: EmailSettings
    notifications: NotificationSettings
    onboarding: OnboardingSettings
    featureFlags: AdminFeatureFlag[]
  }> {
    const [product, learning, email, notifications, onboarding, featureFlags] = await Promise.all([
      this.getProductSettings(options),
      this.getLearningSettings(options),
      this.getEmailSettings(options),
      this.getNotificationSettings(options),
      this.getOnboardingSettings(options),
      this.getFeatureFlags(),
    ])
    return { product, learning, email, notifications, onboarding, featureFlags }
  }

  /**
   * Everything the admin settings screen needs. A section that could not be read is listed in
   * `failedSections` and carries placeholder defaults, so the screen can show an error for it
   * instead of a form whose save would overwrite the real record.
   */
  public static async getAdminWorkspaceSettings(): Promise<AdminWorkspaceSettings> {
    const failedSections: SettingsSectionKey[] = []
    const orFailed = <T>(section: SettingsSectionKey, read: Promise<T>): Promise<T> =>
      read.catch(() => {
        failedSections.push(section)
        return getDefaultSettings<T>(section)
      })
    const [product, learning, email, notifications, onboarding, featureFlags] = await Promise.all([
      orFailed('product', this.getProductSettings(STRICT)),
      orFailed('learning', this.getLearningSettings(STRICT)),
      orFailed('email', this.getEmailSettings(STRICT)),
      // Nothing on the screen edits this section (it points to Communications), so it stays tolerant.
      this.getNotificationSettings(),
      orFailed('onboarding', this.getOnboardingSettings(STRICT)),
      orFailed('feature-flags', this.getFeatureFlags()),
    ])
    return {
      data: { product, learning, email, notifications, onboarding, 'feature-flags': featureFlags },
      failedSections,
      unusedKeys: UNUSED_SETTING_KEYS,
    }
  }
}