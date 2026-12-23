import type { EmailActivity } from '@/components/admin/communications/AutomationRow'
import { AUTOMATION_METADATA } from '@/lib/notifications/automations/service'
import { createServiceRoleClient } from '@/lib/supabase'

const WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/**
 * What every automatic email delivered in the last 30 days, broadcasts left out. An email that
 * could not be counted is missing, so nobody mistakes it for one that sent nothing.
 */
export async function loadAutomationActivity(): Promise<Record<string, EmailActivity>> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - WINDOW_MS).toISOString()

  const entries = await Promise.all(
    AUTOMATION_METADATA.map(async ({ key }): Promise<[string, EmailActivity] | null> => {
      const { data, count, error } = await supabase
        .from('email_queue')
        .select('created_at', { count: 'exact' })
        .eq('template_key', key)
        .eq('status', 'delivered')
        .is('broadcast_id', null)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1)
      if (error) {
        console.error(`[communications] Could not count ${key}:`, error.message)
        return null
      }
      return [key, { delivered: count ?? 0, lastAt: data[0]?.created_at ?? null }]
    })
  )
  return Object.fromEntries(entries.filter((entry) => entry !== null))
}
