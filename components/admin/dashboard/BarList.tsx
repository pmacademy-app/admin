import React from 'react'
import { cn } from '@/lib/utils'

export interface BarRow {
  key: string
  label: string
  /** What the bar stands for, written out: "893 people". */
  value: string
  /** The same number read another way, usually its share: "63%". */
  note?: string
  /** Length of the bar, 0 to 100. */
  length: number
  /** One sentence on what is counted. */
  hint?: string
}

/** For numbers that are not shares of one whole: the largest fills the row. */
export function toLargest(values: readonly number[]): (value: number) => number {
  const largest = Math.max(1, ...values)
  return (value) => (value / largest) * 100
}

/** Numbers of one kind, compared by length. Every value is also written out, so it needs no table. */
export function BarList({ label, rows }: { label: string; rows: readonly BarRow[] }) {
  return (
    <ol aria-label={label} className="space-y-4">
      {rows.map((row) => (
        <li key={row.key} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="font-medium text-admin-fg">{row.label}</span>
            <span className="shrink-0 tabular-nums text-admin-fg-muted">
              <span className="font-semibold text-admin-fg">{row.value}</span>
              {row.note && `, ${row.note}`}
            </span>
          </div>
          <div aria-hidden="true" className="h-2.5 rounded-sm bg-admin-surface-raised">
            <div
              className={cn('h-full max-w-full rounded-r-sm bg-admin-accent', row.length > 0 && 'min-w-0.5')}
              style={{ width: `${row.length}%` }}
            />
          </div>
          {row.hint && <p className="text-xs leading-relaxed text-admin-fg-muted">{row.hint}</p>}
        </li>
      ))}
    </ol>
  )
}
