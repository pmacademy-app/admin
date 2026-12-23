import { createServiceRoleClient, type Json } from '../supabase'

/**
 * One `system_settings` row, read together with its version and written only over that version.
 * Several admins (and tabs) change the same row, and a plain write would drop what someone else
 * saved after the read.
 */

export interface SettingsRow {
  value: unknown
  /** The version. Null when the row does not exist yet. */
  updatedAt: string | null
}

/** Throws when the database cannot be read, so it is never taken for a row that does not exist. */
export async function readSettingsRow(key: string): Promise<SettingsRow> {
  const { data, error } = await createServiceRoleClient()
    .from('system_settings')
    .select('value, updated_at')
    .eq('key', key)
    .maybeSingle()
  if (error) throw new Error(`${key} could not be read: ${error.message}`)
  return data ? { value: data.value, updatedAt: data.updated_at } : { value: null, updatedAt: null }
}

/** Returns the new version, or null when someone else saved after `version` was read. */
export async function writeSettingsRow(key: string, value: object, version: string | null): Promise<string | null> {
  const table = createServiceRoleClient().from('system_settings')
  const updatedAt = new Date().toISOString()
  const row = { value: value as unknown as Json, updated_at: updatedAt }
  const { data, error } =
    version === null
      ? await table.insert({ key, ...row }).select('key')
      : await table.update(row).eq('key', key).eq('updated_at', version).select('key')
  // 23505: another save created the row first.
  if (error && error.code !== '23505') throw new Error(`${key} was not saved: ${error.message}`)
  return !error && (data ?? []).length > 0 ? updatedAt : null
}
