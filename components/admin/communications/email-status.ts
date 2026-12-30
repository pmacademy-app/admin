import type { AdminTone } from '@/components/admin/ui/tones'

interface EmailStatusText {
  label: string
  tone: AdminTone
  /** What it means for the person who should get the email. */
  meaning: string
}

/** Every state of an email in the queue, in plain words. */
export const EMAIL_STATUSES: Record<string, EmailStatusText> = {
  pending: { label: 'Waiting', tone: 'info', meaning: 'It goes out with the next run of the learner site.' },
  processing: { label: 'Being sent', tone: 'info', meaning: 'The learner site is sending it right now.' },
  retrying: { label: 'Trying again', tone: 'warning', meaning: 'It failed once and is tried again automatically.' },
  delivered: { label: 'Delivered', tone: 'success', meaning: 'The email service accepted it.' },
  failed: { label: 'Failed', tone: 'danger', meaning: 'It did not go out. Retry it when the cause is fixed.' },
  dead_letter: {
    label: 'Gave up',
    tone: 'danger',
    meaning: 'It failed every time it was tried, so nothing tries it again until you do.',
  },
  suppressed: {
    label: 'Blocked address',
    tone: 'neutral',
    meaning: 'The address is blocked, or it unsubscribed or bounced before, so nothing was sent.',
  },
  skipped: { label: 'Left out', tone: 'neutral', meaning: 'It was held back on purpose, so nothing was sent.' },
}

const CAUSES: ReadonlyArray<[pattern: RegExp, explanation: string]> = [
  [/lease expired: max attempts/i, 'Sending stopped half way every time it was tried.'],
  [/lease expired/i, 'Sending stopped half way. It went back into the queue.'],
  [/not_enough_credits|quota|sending limit|daily limit/i, 'The email service has no sends left. Retry after its limit resets.'],
  [/\b429\b|rate.?limit|too many requests/i, 'Too many emails went out at once. Retrying usually works.'],
  [/time(d)? ?out|etimedout|econn|network|fetch failed/i, 'The email service did not answer in time. Retrying usually works.'],
  [
    /mailbox|does not exist|unknown user|invalid.{0,20}(address|recipient|email)|\b550\b/i,
    'The address does not exist or does not take email. Retrying will not help.',
  ],
  [/suppress|unsubscrib/i, 'The address is blocked, or it unsubscribed or bounced before.'],
  [/template|variable|render/i, 'The template could not be filled in. Fix the template before you retry.'],
  [/api.?key|unauthori[sz]ed|\b40[13]\b/i, 'The email service refused the login of the learner site. Check its API key.'],
]

/** Why an email failed, in one sentence. `null` when the message is not a known one. */
export function explainFailure(message: string | null): string | null {
  if (!message) return null
  return CAUSES.find(([pattern]) => pattern.test(message))?.[1] ?? null
}

const LEFT_OUT: Record<string, string> = {
  invalid_address: 'The email service says this address is not correct. Nothing more is sent to it.',
  opted_out: 'This person turned these emails off.',
  email_suppressed: 'The address is blocked, or it unsubscribed or bounced before.',
  broadcast_cancelled: 'The broadcast was cancelled before it went out.',
  broadcast_cancelled_in_flight: 'The broadcast was cancelled while it was being sent, so it may still have arrived.',
  global_pause_active: 'All optional email was paused when its turn came.',
  email_system_disabled_via_flags: 'Email is switched off on the learner site.',
  suppression_check_failed: 'It could not be checked whether the address is blocked.',
  preferences_read_failed: 'The email settings of this person could not be read.',
  frequency_capped: 'They already had their regular email for the day or the week.',
  frequency_check_failed: 'It could not be checked how many emails this person had.',
  expired: 'It was about one day only, and that day was over.',
}

/** Why an email was held back, in one sentence. `null` when the reason is not a known one. */
export function explainSkip(reason: string | null): string | null {
  if (!reason) return null
  if (reason.startsWith('automation_disabled:')) return 'This kind of email was switched off when its turn came.'
  if (reason.startsWith('duplicate_')) return 'They already have this email.'
  return LEFT_OUT[reason] ?? null
}

/** The server refuses these: the person or the owner said no. */
const FINAL_SKIPS: readonly string[] = ['opted_out', 'broadcast_cancelled', 'broadcast_cancelled_in_flight']

const FAILED: readonly string[] = ['failed', 'dead_letter']

/** Can be ticked for "Retry selected". */
export const isFailedEmail = (status: string) => FAILED.includes(status)
/** Has a "Never send again" button: the email did not arrive, and its address is not blocked yet. */
export const canBlockAddress = (status: string) => isFailedEmail(status) || status === 'retrying'
/** Has its own Retry button. */
export function canRetryEmail(status: string, skipReason: string | null): boolean {
  if (skipReason && FINAL_SKIPS.includes(skipReason)) return false
  return isFailedEmail(status) || ['retrying', 'skipped', 'suppressed'].includes(status)
}
