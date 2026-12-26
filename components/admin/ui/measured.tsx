import React from 'react'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { formatNumber } from '@/lib/admin/format'
import type { Measured, WeeklyRow } from '@/lib/admin/measurement'

/** Null is "could not be read", 'missing' is "the table is not there yet". */
export function MeasuredBody<T>({ value, children }: { value: Measured<T> | null; children: (value: T) => React.ReactNode }) {
  if (value === null) return <AdminLoadWarning message="These numbers could not be loaded, so they are unknown." />
  if (value === 'missing') return <AdminEmptyState title="Not collected yet" />
  return <>{children(value)}</>
}

/** A field may be null or missing in old rows. */
export const total = (row: WeeklyRow, key: string): number | null => {
  const value = row.totals[key]
  return typeof value === 'number' ? value : null
}

export const countOrNone = (count: number | null) => (count === null ? 'No data' : formatNumber(count))

/** A percentage never appears without the counts it comes from. */
export function countOf(part: number | null, whole: number | null): string {
  if (part === null || whole === null) return 'No data'
  if (whole === 0) return '0 of 0'
  return `${formatNumber(part)} of ${formatNumber(whole)} (${Math.round((part / whole) * 100)}%)`
}

export function weekName({ weekStart, unfinished }: WeeklyRow): string {
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return `${date.format(new Date(`${weekStart}T00:00:00Z`))}${unfinished ? ' (unfinished)' : ''}`
}
