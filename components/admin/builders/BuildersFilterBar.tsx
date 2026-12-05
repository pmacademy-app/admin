'use client'

import React from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AdminDatePicker } from '@/components/admin/ui/AdminDatePicker'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import {
  CONTRIBUTION_STATUSES,
  CONTRIBUTION_STATUS_LABELS,
  CONTRIBUTION_TYPES,
  CONTRIBUTION_TYPE_LABELS,
} from '@/lib/builders/contribution-schema'
import { BUILDERS_SORTS, BUILDERS_SORT_LABELS, type BuildersFilters } from '@/lib/admin/builders-display'

/** URL values the bar writes; `undefined` removes the param (the default for that filter). */
export type BuildersFilterPatch = Partial<Record<'status' | 'type' | 'from' | 'to' | 'q' | 'sort', string | undefined>>

interface BuildersFilterBarProps {
  filters: BuildersFilters
  onChange: (patch: BuildersFilterPatch) => void
  onClear: () => void
}

const selectClass =
  'h-9 w-full rounded-lg border border-admin-border bg-admin-surface px-2.5 text-xs text-admin-fg transition-colors outline-none focus-visible:border-admin-accent/60 focus-visible:ring-2 focus-visible:ring-admin-accent/30'
const labelClass = 'text-[10px] font-bold uppercase tracking-wider text-admin-fg-subtle'

/**
 * Builders filters: status, type, submitted date range, search and sort. The bar holds no
 * state of its own; every change goes to the URL through `onChange`.
 */
export function BuildersFilterBar({ filters, onChange, onClear }: BuildersFilterBarProps) {
  const isDefault =
    filters.status === 'new' && !filters.type && !filters.from && !filters.to && !filters.q && filters.sort === 'newest'

  return (
    <div className="space-y-3 rounded-xl border border-admin-border bg-admin-surface p-4">
      <AdminSearchInput
        value={filters.q}
        onValueChange={(value) => onChange({ q: value.trim() || undefined })}
        placeholder="Search reference, title, name or email..."
        aria-label="Search contributions"
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <label className="space-y-1.5">
          <span className={labelClass}>Status</span>
          <select
            value={filters.status}
            onChange={(e) => onChange({ status: e.target.value === 'new' ? undefined : e.target.value })}
            className={selectClass}
            aria-label="Status"
          >
            {CONTRIBUTION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {CONTRIBUTION_STATUS_LABELS[status]}
              </option>
            ))}
            <option value="all">All statuses</option>
          </select>
        </label>

        <label className="space-y-1.5">
          <span className={labelClass}>Type</span>
          <select
            value={filters.type ?? ''}
            onChange={(e) => onChange({ type: e.target.value || undefined })}
            className={selectClass}
            aria-label="Type"
          >
            <option value="">All types</option>
            {CONTRIBUTION_TYPES.map((type) => (
              <option key={type} value={type}>
                {CONTRIBUTION_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5">
          <span className={labelClass}>Sort</span>
          <select
            value={filters.sort}
            onChange={(e) => onChange({ sort: e.target.value === 'newest' ? undefined : e.target.value })}
            className={selectClass}
            aria-label="Sort"
          >
            {BUILDERS_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {BUILDERS_SORT_LABELS[sort]}
              </option>
            ))}
          </select>
        </label>

        <div className="col-span-2 space-y-1.5">
          <span className={labelClass}>Submitted</span>
          <div className="flex items-center gap-1.5">
            <AdminDatePicker
              value={filters.from ?? ''}
              onValueChange={(v) => onChange({ from: v || undefined })}
              max={filters.to ?? undefined}
              placeholder="From"
              aria-label="Submitted from"
              className="flex-1"
            />
            <span className="text-xs text-admin-fg-subtle">to</span>
            <AdminDatePicker
              value={filters.to ?? ''}
              onValueChange={(v) => onChange({ to: v || undefined })}
              min={filters.from ?? undefined}
              placeholder="To"
              aria-label="Submitted to"
              className="flex-1"
            />
          </div>
        </div>
      </div>
      {!isDefault && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClear}
          className="border-admin-border bg-admin-surface text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg"
        >
          <RotateCcw aria-hidden="true" />
          Reset to new, newest first
        </Button>
      )}
    </div>
  )
}
