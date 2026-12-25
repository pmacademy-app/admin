/**
 * Proof-nudge readout (Admin R6 / C1): how many people who got each proof nudge did what it asks.
 *
 * Pure: the caller loads the nudge rows from `notification_events` plus the outcome rows for
 * those users, and this module turns them into per-nudge rates. Rates are over distinct users.
 * Rows with a `skipped_reason` (for example old `nudge_holdout` rows) were never sent and are ignored.
 *
 * - `nudge.fellow_eligible`: a user converts when a `fellow_requests` row has `requested_at`
 *   within [first nudge row's created_at, + 14 days].
 * - `nudge.portfolio_ready`: a user converts when their portfolio is *currently* public. There is
 *   no published-at timestamp, so this outcome is not time-bound (the UI says so).
 */
import { PROOF_NUDGE_KEYS, nudgeEventType, type ProofNudgeKey } from '@/lib/growth/proof-nudges'

export const NUDGE_OUTCOME_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

export interface NudgeEventRow {
  user_id: string
  event_type: string
  skipped_reason: string | null
  created_at: string
}

export interface FellowRequestRow {
  user_id: string
  requested_at: string
}

export interface AdminNudgeReadout {
  key: ProofNudgeKey
  name: string
  /** Distinct users who received the initial nudge. */
  sent: number
  /** Distinct users who received the reminder. */
  reminded: number
  /** Share (0..1) of the users who got it that converted. */
  treatedRate: number
}

export interface NudgeReadoutInput {
  events: NudgeEventRow[]
  /** User ids whose portfolio is public right now. */
  publicUserIds: Iterable<string>
  fellowRequests: FellowRequestRow[]
  /** Display names per key; falls back to the key. */
  names?: Partial<Record<ProofNudgeKey, string>>
}

export interface NudgeReadoutResult {
  nudges: AdminNudgeReadout[]
}

/** Every event_type the readout reads (initial + reminder for each nudge). */
export const NUDGE_READOUT_EVENT_TYPES: string[] = PROOF_NUDGE_KEYS.flatMap((key) => [
  nudgeEventType(key, 'initial'),
  nudgeEventType(key, 'reminder'),
])

const rate = (converted: number, total: number) => (total > 0 ? converted / total : 0)

/** Earliest sent initial-row timestamp per user, for one nudge. */
function anchors(events: NudgeEventRow[], eventType: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const row of events) {
    if (row.event_type !== eventType || row.skipped_reason !== null) continue
    const at = Date.parse(row.created_at)
    if (Number.isNaN(at)) continue
    const prev = out.get(row.user_id)
    if (prev === undefined || at < prev) out.set(row.user_id, at)
  }
  return out
}

export function computeNudgeReadout(input: NudgeReadoutInput): NudgeReadoutResult {
  const publicIds = new Set(input.publicUserIds)
  const requestsByUser = new Map<string, number[]>()
  for (const req of input.fellowRequests) {
    const at = Date.parse(req.requested_at)
    if (Number.isNaN(at)) continue
    const list = requestsByUser.get(req.user_id) ?? []
    list.push(at)
    requestsByUser.set(req.user_id, list)
  }

  const converted = (key: ProofNudgeKey, userId: string, anchor: number): boolean => {
    if (key === 'nudge.portfolio_ready') return publicIds.has(userId)
    return (requestsByUser.get(userId) ?? []).some((at) => at >= anchor && at <= anchor + NUDGE_OUTCOME_WINDOW_MS)
  }

  const nudges = PROOF_NUDGE_KEYS.map((key): AdminNudgeReadout => {
    const sent = anchors(input.events, nudgeEventType(key, 'initial'))

    const reminderType = nudgeEventType(key, 'reminder')
    const reminded = new Set(
      input.events.filter((r) => r.event_type === reminderType && r.skipped_reason === null).map((r) => r.user_id),
    )

    let convertedCount = 0
    for (const [id, at] of sent) if (converted(key, id, at)) convertedCount++

    return {
      key,
      name: input.names?.[key] ?? key,
      sent: sent.size,
      reminded: reminded.size,
      treatedRate: rate(convertedCount, sent.size),
    }
  })

  return { nudges }
}

/** Zeroed readout for empty data or a failed load. */
export function emptyNudgeReadout(names?: Partial<Record<ProofNudgeKey, string>>): NudgeReadoutResult {
  return computeNudgeReadout({ events: [], publicUserIds: [], fellowRequests: [], names })
}
