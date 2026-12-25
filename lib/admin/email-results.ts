/** What each email did in the last 30 days: delivered, clicked, unsubscribed, came back. */
import { fetchAllRows, type PageResult } from '@/lib/db/pagination'
import type { createServiceRoleClient } from '@/lib/supabase'

export const RESULT_DAYS = 30
/** Both "came back" and the unsubscribe attribution look this far after a delivery. */
export const FOLLOW_DAYS = 3
const DAY_MS = 86_400_000
/** XP this soon after a delivery is the same sitting, e.g. the lesson after the one that earned the badge. */
const SAME_SITTING_MS = 3_600_000
const ID_CHUNK = 100

export interface EmailResultCounts {
  delivered: number
  failed: number
  /** Null when no click was recorded at all in the period: tracking may be off. */
  clicked: number | null
  unsubscribed: number
  /** Delivered at least three days ago, so "came back" can be judged. */
  judged: number
  cameBack: number
}

export interface DeliveredEmail {
  id: string
  user_id: string | null
  to_email: string
  template_key: string
  delivered_at: string
}

export function computeEmailResults(input: {
  delivered: readonly DeliveredEmail[]
  failed: ReadonlyArray<{ template_key: string }>
  clicks: ReadonlyArray<{ email_queue_id: string | null }>
  suppressions: ReadonlyArray<{ email: string; suppressed_at: string }>
  xp: ReadonlyArray<{ user_id: string | null; created_at: string }>
  now: Date
}): Map<string, EmailResultCounts> {
  const tracked = input.clicks.length > 0
  const clickedIds = new Set(input.clicks.map((event) => event.email_queue_id))
  const results = new Map<string, EmailResultCounts>()
  const of = (key: string) => {
    let row = results.get(key)
    if (!row) {
      row = { delivered: 0, failed: 0, clicked: tracked ? 0 : null, unsubscribed: 0, judged: 0, cameBack: 0 }
      results.set(key, row)
    }
    return row
  }

  const xpTimes = new Map<string, number[]>()
  for (const { user_id, created_at } of input.xp) {
    if (!user_id) continue
    const times = xpTimes.get(user_id)
    if (times) times.push(Date.parse(created_at))
    else xpTimes.set(user_id, [Date.parse(created_at)])
  }

  const byAddress = new Map<string, DeliveredEmail[]>()
  for (const email of input.delivered) {
    const row = of(email.template_key)
    row.delivered += 1
    if (row.clicked !== null && clickedIds.has(email.id)) row.clicked += 1

    const sent = Date.parse(email.delivered_at)
    const until = sent + FOLLOW_DAYS * DAY_MS
    if (until <= input.now.getTime()) {
      row.judged += 1
      if (xpTimes.get(email.user_id ?? '')?.some((at) => at > sent + SAME_SITTING_MS && at <= until)) row.cameBack += 1
    }

    const address = email.to_email.toLowerCase()
    byAddress.set(address, [...(byAddress.get(address) ?? []), email])
  }

  // An unsubscribe counts for the last email delivered to that address before it.
  for (const { email, suppressed_at } of input.suppressions) {
    const at = Date.parse(suppressed_at)
    let last: DeliveredEmail | null = null
    for (const sent of byAddress.get(email.toLowerCase()) ?? []) {
      const time = Date.parse(sent.delivered_at)
      if (time > at || time < at - FOLLOW_DAYS * DAY_MS) continue
      if (!last || time > Date.parse(last.delivered_at)) last = sent
    }
    if (last) of(last.template_key).unsubscribed += 1
  }

  for (const { template_key } of input.failed) of(template_key).failed += 1
  return results
}

/** Throws when a number cannot be read. */
export async function loadEmailResults(
  supabase: ReturnType<typeof createServiceRoleClient>,
  failedStatuses: readonly string[],
  now = new Date()
): Promise<Map<string, EmailResultCounts>> {
  const since = new Date(now.getTime() - RESULT_DAYS * DAY_MS).toISOString()
  const all = <T>(build: (from: number, to: number) => unknown) =>
    fetchAllRows<T>((from, to) => build(from, to) as PromiseLike<PageResult<T>>)

  const [delivered, failed, clicks, suppressions] = await Promise.all([
    all<DeliveredEmail>((from, to) =>
      supabase
        .from('email_queue')
        .select('id, user_id, to_email, template_key, delivered_at')
        .eq('status', 'delivered')
        .gte('delivered_at', since)
        .order('id')
        .range(from, to)
    ),
    all<{ template_key: string }>((from, to) =>
      supabase
        .from('email_queue')
        .select('template_key')
        .in('status', [...failedStatuses])
        .gte('failed_at', since)
        .order('id')
        .range(from, to)
    ),
    all<{ email_queue_id: string | null }>((from, to) =>
      supabase
        .from('email_delivery_events')
        .select('email_queue_id')
        .eq('event_type', 'email.clicked')
        .gte('occurred_at', since)
        .order('id')
        .range(from, to)
    ),
    all<{ email: string; suppressed_at: string }>((from, to) =>
      supabase
        .from('email_suppressions')
        .select('email, suppressed_at')
        .in('reason', ['user_unsubscribe', 'spam_complaint'])
        .gte('suppressed_at', since)
        .order('id')
        .range(from, to)
    ),
  ])

  const ids = [...new Set(delivered.flatMap((email) => (email.user_id ? [email.user_id] : [])))]
  const xp: Array<{ user_id: string | null; created_at: string }> = []
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK)
    xp.push(
      ...(await all<{ user_id: string | null; created_at: string }>((from, to) =>
        supabase
          .from('xp_events')
          .select('user_id, created_at')
          .in('user_id', chunk)
          .gte('created_at', since)
          .order('id')
          .range(from, to)
      ))
    )
  }

  return computeEmailResults({ delivered, failed, clicks, suppressions, xp, now })
}
