'use client'

import React from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cn } from '@/lib/utils'

export interface AdminFilterOption<Value extends string> {
  value: Value
  label: string
}

/** Pick one of a few: the statuses of a list, or its categories. For more than six, use a select. */
export function AdminFilterGroup<Value extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  /** Names the group for screen readers, e.g. "Status". */
  label: string
  options: ReadonlyArray<AdminFilterOption<Value>>
  value: Value
  onChange: (value: Value) => void
  className?: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-admin-border-strong bg-admin-surface p-0.5',
        className
      )}
    >
      {options.map((option) => {
        const isSelected = option.value === value
        return (
          <ButtonPrimitive
            key={option.value}
            aria-pressed={isSelected}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-7 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors max-sm:h-9',
              isSelected
                ? 'bg-admin-accent text-admin-accent-fg'
                : 'text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg'
            )}
          >
            {option.label}
          </ButtonPrimitive>
        )
      })}
    </div>
  )
}
