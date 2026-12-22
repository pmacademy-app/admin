import { pluralize } from '@/lib/admin/format'

/**
 * How the learner site spreads out bulk email (broadcasts, reminders, recaps). These are the
 * defaults in the web repo's lib/notifications/email-lanes.ts. Change both together.
 */
const BULK_PER_RUN = 6
const RUN_MINUTES = 5
const BULK_PER_DAY = 280

export const BULK_PACE = `about ${BULK_PER_RUN} every ${RUN_MINUTES} minutes and at most ${BULK_PER_DAY} a day`

/** Whole days it takes to send this many. */
export const bulkSendDays = (count: number) => Math.ceil(count / BULK_PER_DAY)

function describeDuration(count: number): string {
  if (count > BULK_PER_DAY) return pluralize(bulkSendDays(count), 'day')
  const minutes = Math.ceil(count / BULK_PER_RUN) * RUN_MINUTES
  return minutes < 60 ? pluralize(minutes, 'minute') : pluralize(Math.round(minutes / 60), 'hour')
}

/** When a broadcast to this many people reaches the last one. */
export function describeSendPace(count: number): string {
  if (count <= BULK_PER_RUN) return `They go out within about ${RUN_MINUTES} minutes.`
  return `The learner site spreads them out: ${BULK_PACE}. The last of these goes out in about ${describeDuration(count)}.`
}
