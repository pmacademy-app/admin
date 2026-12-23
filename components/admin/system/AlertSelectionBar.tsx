'use client'

import React from 'react'
import { Check, CheckCheck } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { formatNumber } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

export function SelectAlertCheckbox({
  label,
  checked,
  partly = false,
  onChange,
  className,
  children,
}: {
  /** Names the checkbox for screen readers. */
  label: string
  checked: boolean
  /** Some, not all, of the alerts are selected. */
  partly?: boolean
  onChange: () => void
  className?: string
  /** The text next to the checkbox. */
  children?: React.ReactNode
}) {
  return (
    // The box is 16 px. The area around it that also counts as a tap makes that 40.
    <label
      className={cn("relative flex cursor-pointer items-center gap-2 before:absolute before:-inset-3 before:content-['']", className)}
    >
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = partly
        }}
        onChange={onChange}
        className="relative size-4 shrink-0 cursor-pointer accent-admin-accent"
      />
      {children}
    </label>
  )
}

/** What can be done with the selected alerts. Stays in view while the list scrolls. */
export function AlertSelectionBar({
  count,
  canAcknowledge,
  onAcknowledge,
  onResolve,
  onClear,
}: {
  count: number
  canAcknowledge: boolean
  onAcknowledge: () => void
  onResolve: () => void
  onClear: () => void
}) {
  return (
    <div
      role="region"
      aria-label="Selected alerts"
      className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-2 rounded-xl border border-admin-border-strong bg-admin-surface px-4 py-3 shadow-popover md:bottom-3"
    >
      <p role="status" className="mr-auto text-sm font-semibold tabular-nums text-admin-fg">
        {formatNumber(count)} selected
      </p>
      <AdminButton size="sm" variant="ghost" onClick={onClear}>
        Clear
      </AdminButton>
      <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
        {canAcknowledge && (
          <AdminButton size="sm" icon={Check} onClick={onAcknowledge}>
            Acknowledge
          </AdminButton>
        )}
        <AdminButton size="sm" variant="primary" icon={CheckCheck} onClick={onResolve}>
          Resolve
        </AdminButton>
      </div>
    </div>
  )
}
