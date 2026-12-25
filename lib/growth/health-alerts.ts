/**
 * The four growth and email alerts, one rule for the owner's daily summary (learner site) and
 * the panel. A hand-made copy lives in the admin repo: change both.
 *
 * A number that could not be read is null and raises nothing here; the callers say so.
 */
export interface HealthNumbers {
  signupsLast3Days: number | null
  /** Lessons finished in the last 7 days, and in the 7 before. */
  lessons: number | null
  lessonsBefore: number | null
  /** Unsubscribes and spam reports in the last 7 days, and in the 7 before. */
  optOuts: number | null
  optOutsBefore: number | null
  /** Sends both services had left, on the tighter of today and yesterday (UTC days). */
  sendsLeft: number | null
}

export type HealthAlertKey = 'noSignups' | 'lessonsDown' | 'optOutsUp' | 'lowReserve'

export interface HealthAlert {
  key: HealthAlertKey
  message: string
}

/** Fewer lessons than this in the earlier week is too few to compare. */
const LESSONS_TO_COMPARE = 10
const OPT_OUTS_TO_MATTER = 5
/** Under this many free sends, sign-in emails are at risk. */
export const LOW_SENDS_LEFT = 15

export function healthAlerts(n: HealthNumbers): HealthAlert[] {
  const alerts: HealthAlert[] = []
  if (n.signupsLast3Days === 0) alerts.push({ key: 'noSignups', message: 'No signups in the last 3 days' })
  if (n.lessons !== null && n.lessonsBefore !== null && n.lessonsBefore >= LESSONS_TO_COMPARE && n.lessons * 2 < n.lessonsBefore) {
    alerts.push({
      key: 'lessonsDown',
      message: `Lessons finished fell by more than half: ${n.lessons} in the last 7 days, ${n.lessonsBefore} in the 7 before`,
    })
  }
  if (n.optOuts !== null && n.optOutsBefore !== null && n.optOuts >= OPT_OUTS_TO_MATTER && n.optOuts >= n.optOutsBefore * 2) {
    alerts.push({
      key: 'optOutsUp',
      message: `Unsubscribes and spam reports are up: ${n.optOuts} in the last 7 days, ${n.optOutsBefore} in the 7 before`,
    })
  }
  if (n.sendsLeft !== null && n.sendsLeft < LOW_SENDS_LEFT) {
    alerts.push({ key: 'lowReserve', message: `Only ${n.sendsLeft} emails were left for the day` })
  }
  return alerts
}
