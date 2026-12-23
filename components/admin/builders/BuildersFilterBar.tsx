'use client'

import React from 'react'
import { FilterSearch, FilterSelect, SystemFilterBar } from '@/components/admin/system/SystemFilterBar'
import { AdminDateFilter } from '@/components/admin/ui/AdminDateFilter'
import { AdminField } from '@/components/admin/ui/AdminField'
import {
  CONTRIBUTION_STATUSES,
  CONTRIBUTION_STATUS_LABELS,
  CONTRIBUTION_TYPES,
  CONTRIBUTION_TYPE_LABELS,
} from '@/lib/builders/contribution-schema'
import { BUILDERS_SORTS, BUILDERS_SORT_LABELS, type BuildersFilters } from '@/lib/admin/builders-display'

/** URL values the bar writes. `undefined` removes the param, which means the default. */
export type BuildersFilterPatch = Partial<Record<'status' | 'type' | 'from' | 'to' | 'q' | 'sort', string | undefined>>

const STATUS_OPTIONS = [
  ...CONTRIBUTION_STATUSES.map((value) => ({ value, label: CONTRIBUTION_STATUS_LABELS[value] })),
  { value: 'all', label: 'All statuses' },
]
const TYPE_OPTIONS = CONTRIBUTION_TYPES.map((value) => ({ value, label: CONTRIBUTION_TYPE_LABELS[value] }))
const SORT_OPTIONS = BUILDERS_SORTS.map((value) => ({ value, label: BUILDERS_SORT_LABELS[value] }))

/** New contributions, newest first: what the page opens with. */
export const isDefaultView = ({ status, type, from, to, q, sort }: BuildersFilters) =>
  status === 'new' && !type && !from && !to && !q && sort === 'newest'

/** Holds nothing itself: every change goes to the address through `onChange`. */
export function BuildersFilterBar({
  filters,
  onChange,
  onClear,
}: {
  filters: BuildersFilters
  onChange: (patch: BuildersFilterPatch) => void
  onClear: () => void
}) {
  return (
    <SystemFilterBar onClear={isDefaultView(filters) ? undefined : onClear}>
      <FilterSearch
        label="Search"
        value={filters.q}
        onChange={(q) => onChange({ q: q || undefined })}
        placeholder="Reference, title, name or email"
        className="max-md:col-span-2 md:w-72"
      />
      <FilterSelect
        label="Status"
        value={filters.status}
        onChange={(status) => onChange({ status: status === 'new' ? undefined : status })}
        options={STATUS_OPTIONS}
        allLabel={null}
      />
      <FilterSelect
        label="Type"
        value={filters.type ?? ''}
        onChange={(type) => onChange({ type: type || undefined })}
        options={TYPE_OPTIONS}
        className="md:w-48"
      />
      <AdminField label="Submitted from" className="md:w-40">
        <AdminDateFilter
          value={filters.from ?? ''}
          max={filters.to ?? undefined}
          onValueChange={(from) => onChange({ from: from || undefined })}
        />
      </AdminField>
      <AdminField label="Submitted to" className="md:w-40">
        <AdminDateFilter
          value={filters.to ?? ''}
          min={filters.from ?? undefined}
          onValueChange={(to) => onChange({ to: to || undefined })}
        />
      </AdminField>
      <FilterSelect
        label="Sort by"
        value={filters.sort}
        onChange={(sort) => onChange({ sort: sort === 'newest' ? undefined : sort })}
        options={SORT_OPTIONS}
        allLabel={null}
        className="max-md:col-span-2 md:w-44"
      />
    </SystemFilterBar>
  )
}
