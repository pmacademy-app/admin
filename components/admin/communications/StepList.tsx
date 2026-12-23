'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

/** The steps of a dialog. Takes focus on every step, which also scrolls a long step back to its top. */
export function StepList({ steps, current }: { steps: readonly string[]; current: number }) {
  const ref = React.useRef<HTMLOListElement>(null)
  const shown = React.useRef(current)
  React.useEffect(() => {
    if (shown.current === current) return
    shown.current = current
    ref.current?.focus()
  }, [current])

  return (
    <ol ref={ref} tabIndex={-1} aria-label="Steps" className="flex gap-2 text-xs font-medium outline-none">
      {steps.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? 'step' : undefined}
          className={cn(
            'flex-1 border-t-2 pt-2',
            index <= current ? 'border-admin-accent text-admin-fg' : 'border-admin-border text-admin-fg-muted'
          )}
        >
          {index + 1}. {label}
        </li>
      ))}
    </ol>
  )
}
