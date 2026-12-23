'use client'

import * as React from 'react'
import { AdminInput } from '@/components/admin/ui/AdminControls'

const FIRST_DATE = '2000-01-01'
const LAST_DATE = '2099-12-31'

/** Typing a year passes through 0002, 0020 and 0202. None of those is a date anyone means. */
const isWholeDate = (value: string) => value.length === FIRST_DATE.length && value >= FIRST_DATE && value <= LAST_DATE

export interface AdminDateFilterProps {
  /** The date the list is filtered by, `YYYY-MM-DD`, or an empty string. */
  value: string
  /** Called with a whole date, or with an empty string when the field is cleared. */
  onValueChange: (value: string) => void
  min?: string
  max?: string
  className?: string
  'aria-label'?: string
}

/**
 * A date that filters a list while the page is open. It keeps what is being typed and passes on
 * whole dates only. Leaving it half typed brings back the date the list is filtered by.
 */
export function AdminDateFilter({ value, onValueChange, max = LAST_DATE, ...props }: AdminDateFilterProps) {
  const [draft, setDraft] = React.useState(value)
  const [applied, setApplied] = React.useState(value)
  const [seenValue, setSeenValue] = React.useState(value)

  if (value !== seenValue) {
    setSeenValue(value)
    // The answer to a date sent from here comes back late and must not undo newer typing.
    if (value !== applied) {
      setApplied(value)
      setDraft(value)
    }
  }

  return (
    <AdminInput
      {...props}
      type="date"
      max={max}
      value={draft}
      onChange={({ target }) => {
        setDraft(target.value)
        // A date with one part still empty also has no value, which is not the same as cleared.
        const isCleared = target.value === '' && !target.validity.badInput
        if (!isCleared && !isWholeDate(target.value)) return
        setApplied(target.value)
        onValueChange(target.value)
      }}
      onBlur={({ target }) => {
        // Emptying the parts one by one reports only the first of them, so look again on the way out.
        const isCleared = target.value === '' && !target.validity.badInput
        if (!isCleared || applied === '') {
          setDraft(applied)
          return
        }
        setApplied('')
        onValueChange('')
      }}
    />
  )
}
