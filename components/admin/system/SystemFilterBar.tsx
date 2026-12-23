'use client'

import React from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import type { FilterOption } from '@/components/admin/system/error-labels'
import { cn } from '@/lib/utils'

/**
 * Puts a button on one line with the fields next to it: a field keeps an empty line for its
 * error, which would push the button down.
 */
export const FIELD_ROW = 'items-end [&_[aria-live]:empty]:-mt-1.5'

/** The row of filters above a System or Builders list. */
export function SystemFilterBar({
  lead,
  activeCount = 0,
  children,
  onClear,
}: {
  /** The filter that stays in view on a phone. With it, the others go behind a "Filters" button there. */
  lead?: React.ReactNode
  /** How many of the filters behind that button are set. */
  activeCount?: number
  children: React.ReactNode
  /** Shown while a filter is set. */
  onClear?: () => void
}) {
  const [isOpen, setIsOpen] = React.useState(false)
  const panelId = React.useId()

  return (
    <div role="search" className={cn('grid grid-cols-2 gap-3 md:flex md:flex-wrap', FIELD_ROW)}>
      {lead && (
        <div className="col-span-2 flex items-end gap-3 md:contents">
          {lead}
          <AdminButton
            icon={SlidersHorizontal}
            aria-expanded={isOpen}
            aria-controls={panelId}
            onClick={() => setIsOpen((open) => !open)}
            className="shrink-0 md:hidden"
          >
            {activeCount > 0 ? `Filters (${activeCount})` : 'Filters'}
          </AdminButton>
        </div>
      )}
      <div id={panelId} className={cn('contents', lead && !isOpen && 'max-md:hidden')}>
        {children}
      </div>
      {onClear && (
        <AdminButton variant="ghost" className="max-md:col-span-2" onClick={onClear}>
          Clear filters
        </AdminButton>
      )}
    </div>
  )
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel = 'All',
  className = 'md:w-40',
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: readonly FilterOption[]
  /** The choice that means no filter. `null` when one of the options is always on. */
  allLabel?: string | null
  className?: string
}) {
  return (
    <AdminField label={label} className={className}>
      <AdminSelect value={value} onChange={(event) => onChange(event.target.value)}>
        {allLabel !== null && <option value="">{allLabel}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </AdminSelect>
    </AdminField>
  )
}

export function FilterSearch({
  label,
  value,
  onChange,
  placeholder,
  className = 'max-md:col-span-2 md:w-56',
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
}) {
  return (
    <AdminField label={label} className={className}>
      {({ id }) => (
        <AdminSearchInput
          id={id}
          aria-label={label}
          value={value}
          onValueChange={(next) => onChange(next.trim())}
          placeholder={placeholder}
        />
      )}
    </AdminField>
  )
}
