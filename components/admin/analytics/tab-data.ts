import { describeRange, type RangeText } from '@/components/admin/dashboard/range-text'
import type { AdminAnalyticsWorkspaceData } from '@/lib/admin/types'

/** What every tab gets next to its own numbers. */
export interface TabContext {
  range: RangeText
  /**
   * Some numbers could not be read, and the service then leaves a zero. A zero cannot be told
   * from a real one, so it becomes null and shows as "Unavailable".
   */
  read: (value: number) => number | null
}

export function tabContext(data: AdminAnalyticsWorkspaceData): TabContext {
  return {
    range: describeRange(data.range),
    read: (value) => (data.failed && value === 0 ? null : value),
  }
}

/** A total failure leaves no days at all. A range that loaded has at least one. */
export const nothingLoaded = (data: AdminAnalyticsWorkspaceData) =>
  Boolean(data.failed) && data.overview.consolidatedSeries.length === 0

/** ", 12% more than in the period before". Empty when there was nothing to compare with. */
export function comparedWithBefore(change: number | null): string {
  if (change === null) return ''
  if (change === 0) return ', the same as in the period before'
  return `, ${Math.abs(change)}% ${change > 0 ? 'more' : 'fewer'} than in the period before`
}
