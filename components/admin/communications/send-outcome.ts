import { people, type MessageNoun } from '@/components/admin/communications/send-problem'
import type { BroadcastRecord, ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import { formatDateTime, pluralize } from '@/lib/admin/format'
import type { ExecuteInAppResult, InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'

interface OutcomeRow {
  label: string
  count: number
  note?: string
}

/** What a send did, or where a message stands when the answer to its send got lost. */
export interface SendOutcome {
  title: string
  notice: string
  rows: OutcomeRow[]
  isComplete: boolean
  /** People are left, and sending again reaches them. */
  canContinue: boolean
  /** It may be running right now, so the numbers are not final. */
  mayBeRunning?: true
  /** Shows a link to the queue, where the delivery can be followed. */
  isEmail: boolean
}

const EMAIL_LEFT_OUT = 'Unsubscribed, turned email off, or already have this email.'
const NOTE_LEFT_OUT = 'Turned these notifications off.'

/** The people a run did not reach. After a cancel nobody tries them again. */
const missedRows = (label: string, failed: number, remaining: number, isCancelled: boolean): OutcomeRow[] => [
  { label, count: failed, note: `An error stopped these.${isCancelled ? '' : ' Continuing tries them again.'}` },
  {
    label: 'Still to go',
    count: remaining,
    note: isCancelled ? 'It was cancelled before their turn.' : 'Nobody has tried these people yet.',
  },
]

/** Emails are only queued here. Whether they arrived is on the Queue tab. */
export function emailOutcome(result: ExecuteBroadcastResult): SendOutcome {
  const isCancelled = result.status === 'cancelled'
  return {
    title: result.queued > 0 ? `${pluralize(result.queued, 'email')} queued` : 'No new emails queued',
    notice: result.notice,
    isComplete: result.isComplete,
    canContinue: !result.isComplete && !isCancelled,
    isEmail: true,
    rows: [
      { label: 'Queued', count: result.queued, note: 'Waiting to go out.' },
      { label: 'Left out', count: result.skipped, note: EMAIL_LEFT_OUT },
      ...missedRows('Not queued', result.notQueued, result.remaining, isCancelled),
    ],
  }
}

export function inAppOutcome(result: ExecuteInAppResult): SendOutcome {
  const isCancelled = result.status === 'cancelled'
  return {
    title: `Delivered to ${people(result.delivered)}`,
    notice: result.notice,
    isComplete: result.isComplete,
    canContinue: !result.isComplete && !isCancelled,
    isEmail: false,
    rows: [
      { label: 'Delivered', count: result.delivered, note: 'It is in their inbox on the learner site.' },
      { label: 'Left out', count: result.skipped, note: NOTE_LEFT_OUT },
      ...missedRows('Not delivered', result.failed, result.remaining, isCancelled),
    ],
  }
}

interface Standing {
  noun: MessageNoun
  status: string
  scheduledAt: string | null
  /** The title once everyone on the list is done. */
  doneTitle: string
  doneNotice: string
  /** What has been counted so far. A run counts at its end, so while it runs this can be too low. */
  counted: OutcomeRow[]
  /** At most this many people are left. */
  left: number
}

/** Where a message stands. The numbers of an unfinished one are not final, so it never shows a zero. */
function describeStanding({ noun, status, scheduledAt, doneTitle, doneNotice, counted, left }: Standing) {
  if (status === 'completed') {
    return { title: doneTitle, notice: doneNotice, rows: counted, isComplete: true, canContinue: false }
  }

  const rows = [...counted, { label: 'Still to go', count: left, note: 'At most this many.' }].filter(({ count }) => count > 0)
  if (status === 'scheduled') {
    const notice = `It goes out ${formatDateTime(scheduledAt)}, India time.`
    return { title: `The ${noun} is scheduled`, notice, rows: [], isComplete: false, canContinue: false }
  }
  if (status === 'cancelled') {
    const reached = rows.filter(({ label }) => label !== 'Still to go')
    return { title: `The ${noun} was cancelled`, notice: 'Nobody else gets it.', rows: reached, isComplete: false, canContinue: false }
  }
  if (status === 'sending') {
    const notice =
      'It may still be running. Wait a minute, then check again. If people are left by then, continue: nobody gets it twice.'
    return { title: 'Sending has started', notice, rows, isComplete: false, canContinue: true, mayBeRunning: true as const }
  }
  const notice = 'Some people do not have it yet. Continue to reach them: nobody gets it twice.'
  return { title: 'Sending stopped part way', notice, rows, isComplete: false, canContinue: true }
}

export function broadcastStanding(broadcast: BroadcastRecord): SendOutcome {
  const { status, scheduled_at, total_recipients, sent_count, skipped_count, failed_count } = broadcast
  return {
    isEmail: true,
    ...describeStanding({
      noun: 'email',
      status,
      scheduledAt: scheduled_at,
      doneTitle: `${pluralize(sent_count, 'email')} queued`,
      doneNotice: 'The whole list is done. Emails that are still waiting in the queue go out by themselves.',
      counted: [
        { label: 'Queued', count: sent_count, note: 'Waiting to go out, or out already.' },
        { label: 'Left out', count: skipped_count, note: EMAIL_LEFT_OUT },
        { label: 'Failed', count: failed_count },
      ],
      left: Math.max(0, (total_recipients ?? 0) - sent_count - skipped_count - failed_count),
    }),
  }
}

export function noteStanding(note: InAppBroadcastItem): SendOutcome {
  const { status, scheduledAt, totalTargeted, totalDelivered } = note
  const others = Math.max(0, totalTargeted - totalDelivered)
  const delivered = { label: 'Delivered', count: totalDelivered, note: 'It is in their inbox on the learner site.' }
  return {
    isEmail: false,
    ...describeStanding({
      noun: 'note',
      status,
      scheduledAt,
      doneTitle: `Delivered to ${people(totalDelivered)}`,
      doneNotice: 'The whole list is done, so there is nothing left to send.',
      // Only a finished note tells that the others were left out on purpose.
      counted: status === 'completed' ? [delivered, { label: 'Left out', count: others, note: NOTE_LEFT_OUT }] : [delivered],
      left: others,
    }),
  }
}
