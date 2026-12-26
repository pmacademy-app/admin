import { WEEKLY_EMAIL_KEYS } from '@/lib/growth/weekly-emails'
import type { EmailProviderName } from './config'

/**
 * Two email lanes, each with its own providers and daily allowance.
 *
 *   transactional  important mail: auth, welcome, certificate, capstone review (also when
 *                  it publishes the capstone: that email carries the feedback), Fellow
 *                  granted, admin messages. Resend first (100/day), then Brevo, and may
 *                  use both providers' whole allowance.
 *   marketing      "regular" mail: broadcasts, reminders, recaps, lifecycle, proof nudges,
 *                  badge, level up, module complete and portfolio notices. Brevo up to 280,
 *                  then Resend up to 70 (350 a day), so 20 + 30 = 50 sends a day stay free
 *                  for important mail. Broadcasts and the weekly emails to quiet learners use Brevo only.
 *
 * Both lanes draw on the same per-provider counter (email_provider_quota, one row per
 * provider per UTC day). Regular mail simply stops at a lower ceiling. Counters reset at
 * 00:00 UTC.
 *
 * Limits can be tuned with env vars without a code change:
 *   RESEND_DAILY_LIMIT (100), BREVO_DAILY_LIMIT (300),
 *   BREVO_TRANSACTIONAL_RESERVE (20), RESEND_TRANSACTIONAL_RESERVE (30).
 */
export type EmailLane = 'transactional' | 'marketing'

function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name])
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : fallback
}

export function providerDailyLimit(provider: EmailProviderName): number {
  return provider === 'resend' ? envInt('RESEND_DAILY_LIMIT', 100) : envInt('BREVO_DAILY_LIMIT', 300)
}

/** Brevo sends a day held back for transactional overflow. */
export function brevoTransactionalReserve(): number {
  return Math.min(providerDailyLimit('brevo'), envInt('BREVO_TRANSACTIONAL_RESERVE', 20))
}

/** The marketing lane's daily ceiling on Brevo (300 - 20 = 280 by default). */
export function marketingDailyCap(): number {
  return Math.max(0, providerDailyLimit('brevo') - brevoTransactionalReserve())
}

/** Resend sends a day held back for important mail. */
export function resendTransactionalReserve(): number {
  return Math.min(providerDailyLimit('resend'), envInt('RESEND_TRANSACTIONAL_RESERVE', 30))
}

/** Everything both providers can send in a day (400 by default). */
export function totalDailyCapacity(): number {
  return providerDailyLimit('resend') + providerDailyLimit('brevo')
}

export interface LaneStep {
  provider: EmailProviderName
  /** The ceiling to reserve against on that provider's counter. */
  limit: number
}

/**
 * Providers to try in order, with the ceiling each may use, for a lane. `priority` is a
 * regular email's queue priority: broadcasts and the weekly emails may not use Resend.
 */
export function laneProviders(lane: EmailLane, priority?: number): LaneStep[] {
  if (lane === 'transactional') {
    return [
      { provider: 'resend', limit: providerDailyLimit('resend') },
      { provider: 'brevo', limit: providerDailyLimit('brevo') },
    ]
  }
  const steps: LaneStep[] = [{ provider: 'brevo', limit: marketingDailyCap() }]
  if (priority === undefined || priority < BROADCAST_PRIORITY) {
    steps.push({ provider: 'resend', limit: providerDailyLimit('resend') - resendTransactionalReserve() })
  }
  // A ceiling of 0 means "none" to the quota reservation, so such a step is left out.
  return steps.filter((step) => step.limit > 0)
}

/**
 * The lane's steps limited to providers that have credentials. With no provider configured
 * at all (local development, tests, simulated sends) the lane's normal order is kept, so the
 * simulated transport still runs instead of every send being refused. When only the other
 * provider is configured the list is empty: sending through it anyway would pass its ceiling.
 */
export function usableLaneProviders(
  lane: EmailLane,
  isConfigured: (p: EmailProviderName) => boolean,
  priority?: number
): LaneStep[] {
  const steps = laneProviders(lane, priority)
  const configured = steps.filter((s) => isConfigured(s.provider))
  return isConfigured('brevo') || isConfigured('resend') ? configured : steps
}

const BROADCAST_PRIORITY = 17
/** For a regular template that has no place of its own below. */
const DEFAULT_REGULAR_PRIORITY = 15

/**
 * Regular (marketing lane) templates and who goes first when more are waiting than can be
 * sent. All are >= 10, the queue's bulk priority, so `laneFor` agrees on a stored row.
 */
const REGULAR_PRIORITIES: Record<string, number> = {
  'lifecycle.streak_at_risk': 11,
  'lifecycle.freeze_used': 11,
  'achievement.badge_earned': 12,
  'achievement.level_up': 12,
  'learning.module_complete': 12,
  'achievement.portfolio_published': 12,
  'lifecycle.d1_never_started': 13,
  'lifecycle.d3_never_started': 13,
  'lifecycle.d3_started_not_finished': 13,
  'lifecycle.streak_broken': 13,
  'lifecycle.d7_never_started': 13,
  'lifecycle.d14_never_started': 13,
  'lifecycle.d30_never_started': 13,
  'lifecycle.d60_quiet': 13,
  'lifecycle.d90_quiet': 13,
  'learning.daily_reminder': 14,
  'lifecycle.lesson_below_70': 15,
  'lifecycle.capstone_draft': 15,
  'lifecycle.capstone_changes': 15,
  'lifecycle.next_module': 15,
  'lifecycle.certificate_followup': 15,
  'nudge.portfolio_ready': 15,
  'nudge.fellow_eligible': 15,
  'learning.weekly_recap': 16,
  'marketing.campaign': BROADCAST_PRIORITY,
  ...Object.fromEntries(WEEKLY_EMAIL_KEYS.map((key) => [key, 18])),
}

const MARKETING_TEMPLATE_PREFIXES = ['marketing.', 'lifecycle.', 'nudge.']

/** The queue's bulk priority (PRIORITY_MATRIX.bulk.level). */
const BULK_PRIORITY = 10

export interface LaneInput {
  templateKey: string
  priority?: number | null
  broadcastId?: string | null
}

/** Which lane a message belongs to. Auth templates are always transactional. */
export function laneFor(input: LaneInput): EmailLane {
  const key = input.templateKey || ''
  if (key.startsWith('auth.')) return 'transactional'
  if (input.broadcastId) return 'marketing'
  if (typeof input.priority === 'number' && input.priority >= BULK_PRIORITY) return 'marketing'
  if (key in REGULAR_PRIORITIES) return 'marketing'
  if (MARKETING_TEMPLATE_PREFIXES.some((p) => key.startsWith(p))) return 'marketing'
  return 'transactional'
}

/** The queue priority of a regular email, or null for an important one. */
export function regularPriority(templateKey: string, broadcastId?: string | null): number | null {
  if (laneFor({ templateKey, broadcastId }) !== 'marketing') return null
  if (broadcastId) return BROADCAST_PRIORITY
  return REGULAR_PRIORITIES[templateKey] ?? DEFAULT_REGULAR_PRIORITY
}

/**
 * Marketing sends are spaced out instead of sent in a burst: at most this many per
 * queue run (every 5 minutes), one after another with MARKETING_SEND_GAP_MS between
 * them. 350 a day then spreads over the day rather than leaving in one go.
 */
export const MARKETING_SENDS_PER_RUN = envInt('MARKETING_SENDS_PER_RUN', 12)
export const MARKETING_SEND_GAP_MS = envInt('MARKETING_SEND_GAP_MS', 2_000)

/** Milliseconds until the next 00:00 UTC, plus a small spread so a backlog does not all fire at once. */
export function msUntilNextUtcDay(now = new Date(), spreadMs = 15 * 60 * 1000): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)
  return Math.max(60_000, next - now.getTime()) + Math.floor(Math.random() * spreadMs)
}

/**
 * When a regular email refused by a daily limit comes back: 03:00 UTC (8:30 AM IST) on the
 * next UTC day, so it does not arrive at 00:00 UTC, which is 5:30 AM IST.
 */
export function msUntilNextRegularDay(now = new Date(), spreadMs?: number): number {
  return msUntilNextUtcDay(now, spreadMs) + 3 * 60 * 60 * 1000
}
