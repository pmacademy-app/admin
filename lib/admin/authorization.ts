import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase'

/** `unknown` means the flag could not be read: refuse access, but do not say the account lacks it. */
export type AdminStatus = 'admin' | 'not_admin' | 'unknown'

/**
 * Resolves whether a user holds administrator authorization.
 *
 * Admin status comes only from the `users.is_admin` database flag. Email addresses and
 * token claims never grant admin access. A missing row is `not_admin`; a failed read is
 * `unknown`, so callers can offer a retry instead of telling an admin they have no access.
 * Only `admin` may ever be let in.
 *
 * The Supabase client must be scoped to the requesting user (their own access
 * token) so Row Level Security permits reading the user's own row. The service
 * role client also works for server-side guards.
 */
export async function lookupAdminStatus(
  supabase: SupabaseClient<Database>,
  userId: string
): Promise<AdminStatus> {
  if (!userId) return 'not_admin'

  try {
    const { data, error } = await supabase
      .from('users')
      .select('is_admin')
      .eq('id', userId)
      .maybeSingle()

    if (error) {
      console.error('[admin] is_admin lookup failed:', { userId, code: error.code })
      return 'unknown'
    }
    return (data as unknown as { is_admin?: boolean } | null)?.is_admin === true ? 'admin' : 'not_admin'
  } catch (err) {
    console.error('[admin] is_admin lookup failed:', err)
    return 'unknown'
  }
}
