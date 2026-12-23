import React from 'react'
import { cn } from '@/lib/utils'

/**
 * Thin progress bar with an optional label. Used for course progress and per-module
 * completion.
 */
export function AdminProgressBar({
  value,
  label,
  className,
  barClassName,
  showValue = true,
}: {
  /** Percentage from 0 to 100. */
  value: number
  /** Optional left-aligned label text. */
  label?: string
  className?: string
  barClassName?: string
  showValue?: boolean
}) {
  const clamped = Math.min(100, Math.max(0, value))

  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2">
          {label && <span className="text-xs font-semibold text-admin-fg-muted truncate">{label}</span>}
          {showValue && (
            <span className="shrink-0 text-xs font-semibold tabular-nums text-admin-fg-muted">
              {clamped.toFixed(1)}%
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(clamped)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label || 'Progress'}
        className="h-1.5 w-full overflow-hidden rounded-full bg-admin-border"
      >
        <div
          className={cn('h-full rounded-full bg-admin-accent', barClassName)}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  )
}
