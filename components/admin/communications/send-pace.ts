import { pluralize } from '@/lib/admin/format'

/**
 * How the learner site spreads out broadcasts: they may use 280 of the 350 regular emails a day.
 * These are the defaults in lib/notifications/email-lanes.ts, the same file as in the web repo.
 */
const BULK_PER_RUN = 12
const RUN_MINUTES = 5
const BULK_PER_DAY = 280

export const BULK_PACE = `about ${BULK_PER_RUN} every ${RUN_MINUTES} minutes and at most ${BULK_PER_DAY} a day`

/** Whole days it takes to send this many. */
export const bulkSendDays = (count: number) => Math.ceil(count / BULK_PER_DAY)

const DAY_MINUTES = 24 * 60

/** How long it takes to send this many when nothing else waits in front of them. */
const sendMinutes = (count: number) =>
  count > BULK_PER_DAY ? bulkSendDays(count) * DAY_MINUTES : Math.ceil(count / BULK_PER_RUN) * RUN_MINUTES

/**
 * Whether emails queued that long ago are probably still going out. A guess from the pace, with room
 * for a delay: twice the time, but never more than a day extra.
 */
export function isProbablySending(count: number, queuedMsAgo: number): boolean {
  const minutes = sendMinutes(count)
  return queuedMsAgo < (minutes + Math.min(minutes, DAY_MINUTES)) * 60_000
}

function describeDuration(count: number): string {
  if (count > BULK_PER_DAY) return pluralize(bulkSendDays(count), 'day')
  const minutes = sendMinutes(count)
  return minutes < 60 ? pluralize(minutes, 'minute') : pluralize(Math.round(minutes / 60), 'hour')
}

/** When a broadcast to this many people reaches the last one. */
export function describeSendPace(count: number): string {
  if (count <= BULK_PER_RUN) return `They go out within about ${RUN_MINUTES} minutes.`
  return `The learner site spreads them out: ${BULK_PACE}. The last of these goes out in about ${describeDuration(count)}.`
}
