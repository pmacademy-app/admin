import type { AdminTone } from '@/components/admin/ui/tones'
import { people } from '@/components/admin/communications/send-problem'

const MINUTE_MS = 60 * 1000
/** A "Send now" works for a minute at most (`maxDuration` of the execute routes), then it was cut off. */
const CONSOLE_RUN_MS = MINUTE_MS
/** The learner site returns to a scheduled message every 5 minutes. After two missed runs nobody is on it. */
const LEARNER_RUN_MS = 10 * MINUTE_MS

export interface StartedMessage {
  status: string
  scheduledAt: string | null
  updatedAt: string
  /** The send from this page ended with people left, so nobody has to wait to find out. */
  isCutOff?: boolean
}

/** Someone is working through the list right now, and finishes it without help. */
function isRunning({ status, scheduledAt, updatedAt, isCutOff }: StartedMessage, now: number): boolean {
  if (status !== 'sending' || isCutOff) return false
  return now - Date.parse(updatedAt) < (scheduledAt ? LEARNER_RUN_MS : CONSOLE_RUN_MS)
}

const isUnfinished = ({ status }: StartedMessage) => status === 'sending' || status === 'failed'

export const canContinue = (message: StartedMessage, now: number): boolean =>
  isUnfinished(message) && !isRunning(message, now)

export const continueLabel = (status: string) => (status === 'failed' ? 'Finish sending' : 'Continue sending')

/** The badge of a message that started and is not over, or `null` for every other one. */
export function describeUnfinished(message: StartedMessage, now: number): { label: string; tone: AdminTone } | null {
  if (isRunning(message, now)) return { label: 'Sending', tone: 'info' }
  if (!isUnfinished(message)) return null
  return { label: 'Stopped part way', tone: message.status === 'failed' ? 'danger' : 'warning' }
}

/** "Up to", because a run that was cut off may not have counted its last people. */
export function describeLeft(total: number | null, handled: number): string | null {
  const left = (total ?? 0) - handled
  return left > 0 ? `Up to ${people(left)} left` : null
}
