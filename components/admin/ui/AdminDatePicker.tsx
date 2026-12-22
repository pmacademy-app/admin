import React from 'react'
import { AdminInput } from '@/components/admin/ui/AdminControls'

export interface AdminDatePickerProps {
  /** `YYYY-MM-DD`, or an empty string. */
  value: string
  onValueChange: (value: string) => void
  min?: string
  max?: string
  disabled?: boolean
  id?: string
  /** Names the field when nothing else does. A date field cannot show a placeholder. */
  placeholder?: string
  className?: string
  'aria-label'?: string
}

/** A date field that opens the browser's own calendar. */
export function AdminDatePicker({
  onValueChange,
  placeholder,
  'aria-label': ariaLabel = placeholder,
  ...props
}: AdminDatePickerProps) {
  return (
    <AdminInput
      type="date"
      {...props}
      aria-label={ariaLabel}
      onChange={(event) => onValueChange(event.target.value)}
    />
  )
}
