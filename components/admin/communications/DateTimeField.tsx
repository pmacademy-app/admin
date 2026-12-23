'use client'

import * as React from 'react'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { formatDateTime, fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/admin/format'

const INDIA_OFFSET_MINUTES = -330

/**
 * Which clock the field uses. The browser reads the field in the zone of the device, while the
 * rest of the console shows India time, so on any other device both are shown.
 */
function describeZone(value: string): string {
  const iso = fromDateTimeLocalValue(value)
  const isIndia = (iso ? new Date(iso) : new Date(2026, 0, 1)).getTimezoneOffset() === INDIA_OFFSET_MINUTES
  if (isIndia) return 'India time.'
  return iso ? `Time of this device. In India it is ${formatDateTime(iso)}.` : 'Time of this device, not India time.'
}

export type FutureTime = { iso: string; error: null } | { iso: null; error: string }

/** The instant of a field value that has to lie ahead. */
export function readFutureTime(value: string): FutureTime {
  const iso = fromDateTimeLocalValue(value)
  if (!iso) return { iso: null, error: 'Pick a date and a time.' }
  if (Date.parse(iso) <= Date.now()) return { iso: null, error: 'This time has passed. Pick a later one.' }
  return { iso, error: null }
}

export interface DateTimeFieldProps {
  label: string
  /** The value of a datetime-local input. Use `toDateTimeLocalValue` for a stored time. */
  value: string
  onValueChange: (value: string) => void
  /** What happens at that time. The time zone is added to it. */
  hint?: string
  error?: string | null
  required?: boolean
  className?: string
}

/** A date and time that says which time zone it is in. */
export function DateTimeField({ label, value, onValueChange, hint, error, required, className }: DateTimeFieldProps) {
  const [now] = React.useState(() => toDateTimeLocalValue(Date.now()))
  return (
    <AdminField
      label={label}
      hint={[describeZone(value), hint].filter(Boolean).join(' ')}
      error={error}
      required={required}
      className={className}
    >
      <AdminInput type="datetime-local" min={now} value={value} onChange={(event) => onValueChange(event.target.value)} />
    </AdminField>
  )
}
