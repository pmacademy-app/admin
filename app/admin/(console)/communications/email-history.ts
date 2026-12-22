import { CommunicationsService, type AdminEmailHistoryResult } from '@/lib/admin/communications-service'
import { createServiceRoleClient } from '@/lib/supabase'

export interface EmailHistory {
  history: AdminEmailHistoryResult
  /** Why emails on this page were left out, by email id. */
  skipReasons: Record<string, string>
}

/** The history does not carry the reason, and without it the list offers retries that are refused. */
async function loadSkipReasons({ items }: AdminEmailHistoryResult): Promise<Record<string, string>> {
  const ids = items.filter(({ status }) => status === 'skipped' || status === 'suppressed').map(({ id }) => id)
  if (ids.length === 0) return {}
  const { data, error } = await createServiceRoleClient().from('email_queue').select('id, skipped_reason').in('id', ids)
  if (error) {
    console.error('[communications] Could not read why emails were left out:', error.message)
    return {}
  }
  return Object.fromEntries(data.flatMap((row) => (row.skipped_reason ? [[row.id, row.skipped_reason]] : [])))
}

export async function loadEmailHistory(status: string, search: string, page: number): Promise<EmailHistory> {
  const history = await CommunicationsService.getEmailHistory({ status, search, page, pageSize: 25 })
  return { history, skipReasons: await loadSkipReasons(history) }
}
