/**
 * What each email did in the last 30 days. The study and sign-in rules are those of `emailWeeks`
 * in the learner site's lib/growth/weekly-totals.ts, which saves the weekly history.
 */
import { fetchAllRows, type PageResult } from '@/lib/db/pagination'
import type { createServiceRoleClient } from '@/lib/supabase'
import { optionalRows } from './measurement'
import { isMissingTableError } from './ops-signals'

export const RESULT_DAYS = 30
/** Both "studied" and the unsubscribe attribution look this far after a delivery. */
export const FOLLOW_DAYS = 3
const DAY_MS = 86_400_000
/** XP this soon after a delivery is the same sitting, e.g. the lesson after the one that earned the badge. */
const SAME_SITTING_MS = 3_600_000
const ID_CHUNK = 100
/** XP that says nothing about studying. */
const NOT_STUDY = '(referral,user_reset,admin_reset)'

export interface EmailResultCounts {
  delivered: number
  failed: number
  /** Delivered since we record visits: what clicks and sign-ins are counted out of. */
  tracked: number
  /** Of those, delivered at least three days ago. */
  trackedJudged: number
  /** Our own visit record or a Brevo click. Null when neither has anything to go by. */
  clicked: number | null
  unsubscribed: number
  /** Delivered at least three days ago, so studying can be judged. */
  judged: number
  cameBack: number
  /** Delivered at least 14 days ago. */
  judged14: number
  studiedSecondWeek: number
  /** The four below need our own visit record. Null while it is not collected. */
  signedIn: number | null
  neverSignedIn: number | null
  signedInNoStudy: number | null
  cameBackWithoutClick: number | null
}

export function noEmailResults(tracked: boolean, visitsCollected: boolean): EmailResultCounts {
  const visit = visitsCollected ? 0 : null
  return {
    delivered: 0, failed: 0, tracked: 0, trackedJudged: 0, clicked: tracked ? 0 : null, unsubscribed: 0, judged: 0, cameBack: 0,
    judged14: 0, studiedSecondWeek: 0, signedIn: visit, neverSignedIn: visit, signedInNoStudy: visit,
    cameBackWithoutClick: visit,
  }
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
  /** 'missing' while the table of visits does not exist. */
  visits: ReadonlyArray<{ email_queue_id: string; signed_in_at: string | null }> | 'missing'
  /** When visits began to be recorded. Emails from before it can show no click. Null while they are not. */
  trackedFrom: number | null
  now: Date
}): Map<string, EmailResultCounts> {
  const { trackedFrom } = input
  const collected = input.visits !== 'missing' && trackedFrom !== null
  const visits = new Map((input.visits === 'missing' ? [] : input.visits).map((visit) => [visit.email_queue_id, visit]))
  const tracked = collected || input.clicks.length > 0
  const clickedIds = new Set(input.clicks.map((event) => event.email_queue_id))
  const results = new Map<string, EmailResultCounts>()
  const of = (key: string) => {
    let row = results.get(key)
    if (!row) {
      row = noEmailResults(tracked, collected)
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
    const sent = Date.parse(email.delivered_at)
    const measured = collected ? sent >= trackedFrom! : tracked
    const visit = visits.get(email.id)
    const clicked = Boolean(visit) || clickedIds.has(email.id)
    if (measured) row.tracked += 1
    if (measured && clicked) row.clicked! += 1
    if (collected && measured && visit) {
      if (visit.signed_in_at) row.signedIn! += 1
      else row.neverSignedIn! += 1
    }

    const studied = (from: number, to: number) =>
      Boolean(xpTimes.get(email.user_id ?? '')?.some((at) => at > from && at <= to))
    const until = sent + FOLLOW_DAYS * DAY_MS
    if (until <= input.now.getTime()) {
      const soon = studied(sent + SAME_SITTING_MS, until)
      row.judged += 1
      if (soon) row.cameBack += 1
      if (measured) row.trackedJudged += 1
      if (collected && measured) {
        if (soon && !clicked) row.cameBackWithoutClick! += 1
        if (visit?.signed_in_at && !soon) row.signedInNoStudy! += 1
      }
    }
    if (sent + 14 * DAY_MS <= input.now.getTime()) {
      row.judged14 += 1
      if (studied(sent + 7 * DAY_MS, sent + 14 * DAY_MS)) row.studiedSecondWeek += 1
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

  const [delivered, failed, clicks, suppressions, visits, firstView] = await Promise.all([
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
    optionalRows<{ email_queue_id: string; signed_in_at: string | null }>((from, to) =>
      supabase
        .from('email_visits')
        .select('email_queue_id, signed_in_at')
        .gte('first_visit_at', since)
        .order('email_queue_id')
        .range(from, to)
    ),
    // Imported Google Analytics days are older than click tracking, so they must not move its start.
    (async () =>
      supabase.from('page_views').select('view_date').neq('source', 'google_analytics').order('view_date').limit(1).maybeSingle())(),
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
          .not('source_type', 'in', NOT_STUDY)
          .gte('created_at', since)
          .order('id')
          .range(from, to)
      ))
    )
  }

  if (firstView.error && !isMissingTableError(firstView.error)) throw new Error(firstView.error.message)
  // Page views and email visits began together, and the first page view is kept for good.
  const trackedFrom = firstView.data ? Date.parse(`${firstView.data.view_date}T00:00:00+05:30`) + DAY_MS : null
  return computeEmailResults({ delivered, failed, clicks, suppressions, xp, visits, trackedFrom, now })
}
