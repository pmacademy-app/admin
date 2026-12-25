/**
 * The daily email allowance: 350 regular emails and 50 kept free for account and result emails.
 * Built from what the learner site counted per service and UTC day (`email_provider_quota`) and
 * from the delivered queue rows, sorted with the same rule the learner site sends by.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/db/pagination'
import { LOW_SENDS_LEFT } from '@/lib/growth/health-alerts'
import {
  brevoTransactionalReserve,
  laneFor,
  providerDailyLimit,
  resendTransactionalReserve,
  totalDailyCapacity,
} from '@/lib/notifications/email-lanes'
import { createServiceRoleClient } from '@/lib/supabase'

/** Emails a month on Resend's free plan. */
const RESEND_PER_MONTH = 3000
const DAY_MS = 24 * 60 * 60 * 1000

export interface EmailBudgetDay {
  /** UTC day: that is when the services start counting again. */
  date: string
  regular: number
  important: number
  /** What was still free of both services together. */
  room: number
  isLow: boolean
}

export interface EmailBudget {
  /** Oldest first. The last one is today. */
  days: EmailBudgetDay[]
  regularPerDay: number
  reserve: number
  perDay: number
  resendThisMonth: number
  resendPerMonth: number
}

export interface QuotaRow {
  provider: string
  quota_day: string
  sent_count: number
  /** Set when the service itself said it has no credit left. */
  exhausted_at: string | null
}

/** Sends both services still had on a UTC day. The learner site's daily summary counts the same. */
export function sendsLeftOn(rows: readonly QuotaRow[], day: string): number {
  return (['brevo', 'resend'] as const).reduce((sum, provider) => {
    const row = rows.find((r) => r.quota_day === day && r.provider === provider)
    return sum + (row?.exhausted_at ? 0 : Math.max(0, providerDailyLimit(provider) - (row?.sent_count ?? 0)))
  }, 0)
}

/** Throws when a number cannot be read. */
export async function loadEmailBudget(days: number, now = new Date()): Promise<EmailBudget> {
  // Untyped: `email_provider_quota` is not in the generated types.
  const supabase = createServiceRoleClient() as unknown as SupabaseClient
  const today = now.toISOString().slice(0, 10)
  const first = new Date(Date.parse(today) - (days - 1) * DAY_MS).toISOString().slice(0, 10)
  const monthStart = `${today.slice(0, 7)}-01`

  const [quota, emails] = await Promise.all([
    supabase
      .from('email_provider_quota')
      .select('provider, quota_day, sent_count, exhausted_at')
      .gte('quota_day', first < monthStart ? first : monthStart),
    fetchAllRows<{ template_key: string; priority: number | null; broadcast_id: string | null; delivered_at: string }>(
      (from, to) =>
        supabase
          .from('email_queue')
          .select('template_key, priority, broadcast_id, delivered_at')
          .eq('status', 'delivered')
          .gte('delivered_at', first)
          .order('id')
          .range(from, to)
    ),
  ])
  if (quota.error) throw new Error(`The email allowance could not be read: ${quota.error.message}`)
  const counted = quota.data as QuotaRow[]

  const regularByDay = new Map<string, number>()
  for (const { template_key, priority, broadcast_id, delivered_at } of emails) {
    if (laneFor({ templateKey: template_key, priority, broadcastId: broadcast_id }) !== 'marketing') continue
    const day = new Date(delivered_at).toISOString().slice(0, 10)
    regularByDay.set(day, (regularByDay.get(day) ?? 0) + 1)
  }

  const perDay = totalDailyCapacity()
  const reserve = brevoTransactionalReserve() + resendTransactionalReserve()
  return {
    days: Array.from({ length: days }, (_, index) => {
      const date = new Date(Date.parse(first) + index * DAY_MS).toISOString().slice(0, 10)
      const regular = regularByDay.get(date) ?? 0
      const total = counted.filter((row) => row.quota_day === date).reduce((sum, row) => sum + row.sent_count, 0)
      const room = Math.min(sendsLeftOn(counted, date), Math.max(0, perDay - regular))
      return { date, regular, important: Math.max(0, total - regular), room, isLow: room < LOW_SENDS_LEFT }
    }),
    regularPerDay: perDay - reserve,
    reserve,
    perDay,
    resendThisMonth: counted
      .filter((row) => row.provider === 'resend' && row.quota_day >= monthStart)
      .reduce((sum, row) => sum + row.sent_count, 0),
    resendPerMonth: RESEND_PER_MONTH,
  }
}
