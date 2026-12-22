import { globalFeatureFlagService, DEFAULT_FEATURE_FLAGS } from '@/lib/notifications/feature-flags/service'
import type { StandardFeatureFlagKey } from '@/lib/notifications/feature-flags/types'
import { PublicError } from '@/lib/errors/public-error'
import { createServiceRoleClient } from '../supabase'

/**
 * Reading and changing the feature flags from the console.
 *
 * The flags are one `system_settings` row shared with the learner site, which reads it through
 * its own copy of `FeatureFlagService`. That service serves cached or built-in values when the
 * database is down, which is right for a page and wrong for an admin: a save on top of it wrote
 * the built-in values over the live ones. Here a failed read is an error, and a change touches
 * the one key it is about.
 */

export interface AdminFeatureFlag {
  key: StandardFeatureFlagKey
  /** One sentence on what the switch does for learners. */
  description: string
  enabled: boolean
  /** False when nothing on either site reads the flag, so switching it changes nothing. */
  hasEffect: boolean
  /** When an admin last switched it, from the audit log. Null when no change is on record. */
  updatedAt: string | null
}

/** Every flag an admin can switch, in the order the console lists them. */
export const FEATURE_FLAGS: Record<StandardFeatureFlagKey, { description: string; hasEffect: boolean }> = {
  EMAIL_ENABLED: {
    description: 'Sends email to learners. When off, no email goes out, including password resets.',
    hasEffect: true,
  },
  QUEUE_PROCESSING_ENABLED: {
    description: 'Sends the emails waiting in the queue. When off, they wait until you switch it on again.',
    hasEffect: true,
  },
  IN_APP_NOTIFICATIONS_ENABLED: {
    description: 'Shows the notification bell content to learners. When off, the bell is empty and new notifications are not saved.',
    hasEffect: true,
  },
  ACHIEVEMENT_CELEBRATIONS_ENABLED: {
    description: 'Shows learners a one-time celebration for a new certificate, published capstone, Fellow status or finished module.',
    hasEffect: true,
  },
  PRODUCT_HUNT_BANNER_ENABLED: {
    description: 'Shows the Product Hunt launch bar at the top of the public site. It can take two minutes to appear or disappear.',
    hasEffect: true,
  },
  WEEKLY_RECAP_ENABLED: {
    description: 'Not connected to anything. The weekly recap email has its own switch under Automations.',
    hasEffect: false,
  },
  MARKETING_EMAILS_ENABLED: {
    description: 'Not connected to anything. Marketing email goes only to learners who opted in.',
    hasEffect: false,
  },
  SCHEDULER_ENABLED: {
    description: 'Not connected to anything. Scheduled jobs run whether it is on or off.',
    hasEffect: false,
  },
}

export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as StandardFeatureFlagKey[]

const FLAGS_ROW = 'feature_flags'
const FLAG_ACTIONS = ['enable_feature_flag', 'disable_feature_flag']
/** Two admins switching different flags at once: the later write reads again and retries. */
const WRITE_ATTEMPTS = 3

interface StoredFlags {
  /** Everything in the row, including keys this console does not know. */
  value: Record<string, unknown>
  /** Null when the row does not exist yet. */
  updatedAt: string | null
}

async function readStoredFlags(): Promise<StoredFlags> {
  const { data, error } = await createServiceRoleClient()
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', FLAGS_ROW)
    .maybeSingle()
  if (error) throw new Error(`feature flags could not be read: ${error.message}`)
  if (!data) return { value: {}, updatedAt: null }
  const { value } = data
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('the stored feature flags are not an object')
  }
  return { value, updatedAt: data.updated_at }
}

/** When each flag was last switched. Best effort: without it the date is unknown, not wrong. */
async function readLastChanged(): Promise<Map<string, string>> {
  const { data, error } = await createServiceRoleClient()
    .from('admin_audit_logs')
    .select('target_id, created_at')
    .in('action', FLAG_ACTIONS)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(500)
  const latest = new Map<string, string>()
  if (error) {
    console.warn('[feature-flags] Last changed dates could not be read:', error.message)
    return latest
  }
  for (const row of data ?? []) {
    if (row.target_id && row.created_at && !latest.has(row.target_id)) latest.set(row.target_id, row.created_at)
  }
  return latest
}

function describe(key: StandardFeatureFlagKey, enabled: boolean, updatedAt: string | null): AdminFeatureFlag {
  return { key, ...FEATURE_FLAGS[key], enabled, updatedAt }
}

/** Every flag with its live value. Throws when the stored values cannot be read. */
export async function listFeatureFlags(): Promise<AdminFeatureFlag[]> {
  const [stored, lastChanged] = await Promise.all([readStoredFlags(), readLastChanged()])
  return FEATURE_FLAG_KEYS.map((key) => {
    // A key that is not stored runs on its built-in value, exactly as FeatureFlagService reads it.
    const enabled = key in stored.value ? Boolean(stored.value[key]) : DEFAULT_FEATURE_FLAGS[key]
    return describe(key, enabled, lastChanged.get(key) ?? null)
  })
}

/** Switches one flag and leaves every other stored value as it is. Throws unless it was saved. */
export async function setFeatureFlag(key: StandardFeatureFlagKey, enabled: boolean): Promise<AdminFeatureFlag> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const stored = await readStoredFlags()
    const updatedAt = new Date().toISOString()
    if (!(await writeFlags(stored, { ...stored.value, [key]: enabled }, updatedAt))) continue
    // This server uses the new value at once; the others within their ten-second cache.
    await globalFeatureFlagService.ensureHydrated(true)
    return describe(key, enabled, updatedAt)
  }
  throw new PublicError('The switches were being changed by someone else, so this one was not saved. Try again.', {
    status: 409,
    code: 'CONFLICT',
  })
}

/** Writes over the version that was read. False when someone else saved in between. */
async function writeFlags(stored: StoredFlags, value: Record<string, unknown>, updatedAt: string): Promise<boolean> {
  const table = createServiceRoleClient().from('system_settings')
  const row = { value: value as Record<string, never>, updated_at: updatedAt }
  const { data, error } =
    stored.updatedAt === null
      ? await table.insert({ key: FLAGS_ROW, ...row }).select('key')
      : await table.update(row).eq('key', FLAGS_ROW).eq('updated_at', stored.updatedAt).select('key')
  const insertedByOther = error?.code === '23505'
  if (error && !insertedByOther) throw new Error(`the feature flag was not saved: ${error.message}`)
  return !insertedByOther && (data ?? []).length > 0
}
