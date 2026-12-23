'use client'

import React from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminDatePicker } from '@/components/admin/ui/AdminDatePicker'
import { AdminField } from '@/components/admin/ui/AdminField'
import { userFilterChips } from '@/components/admin/users/user-filter-chips'
import type { AdminUserFilters } from '@/lib/admin/types'
import { LEVEL_THRESHOLDS } from '@/lib/xp/xp'

interface UsersFilterBarProps {
  filters: AdminUserFilters
  onFiltersChange: (filters: AdminUserFilters) => void
  onClear: () => void
}

const DAY_OPTIONS = [7, 14, 30, 60, 90]

function SelectFilter({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string | number | undefined
  onChange: (value: string | undefined) => void
  options: ReadonlyArray<{ value: string | number; label: string }>
}) {
  return (
    <AdminField label={label}>
      <AdminSelect controlSize="sm" value={value ?? ''} onChange={(event) => onChange(event.target.value || undefined)}>
        <option value="">Any</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </AdminSelect>
    </AdminField>
  )
}

/** Typing a year passes through 0002, 0020 and 0202. None of those is a date anyone means. */
const FIRST_DATE = '2000-01-01'

/** Keeps what is being typed and passes on only a whole date, or an empty field. */
function DateFilter({ label, value = '', onChange }: { label: string; value?: string; onChange: (value: string | undefined) => void }) {
  const [draft, setDraft] = React.useState(value)
  const [seenValue, setSeenValue] = React.useState(value)
  if (value !== seenValue) {
    setSeenValue(value)
    setDraft(value)
  }

  return (
    <AdminDatePicker
      value={draft}
      aria-label={label}
      onValueChange={(next) => {
        setDraft(next)
        if (next === '' || next >= FIRST_DATE) onChange(next || undefined)
      }}
    />
  )
}

function DateSpanFilter({
  label,
  from,
  to,
  onFromChange,
  onToChange,
}: {
  label: string
  from?: string
  to?: string
  onFromChange: (value: string | undefined) => void
  onToChange: (value: string | undefined) => void
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold text-admin-fg">{label}</legend>
      <div className="flex items-center gap-2">
        <DateFilter label={`${label} from`} value={from} onChange={onFromChange} />
        <span className="text-xs text-admin-fg-muted">to</span>
        <DateFilter label={`${label} until`} value={to} onChange={onToChange} />
      </div>
    </fieldset>
  )
}

/** The filters of the user list. They live in the address, so a filtered list can be linked to. */
export function UsersFilterBar({ filters, onFiltersChange, onClear }: UsersFilterBarProps) {
  const [expanded, setExpanded] = React.useState(false)
  const panelId = React.useId()
  const chips = userFilterChips(filters)
  const set = (patch: Partial<AdminUserFilters>) => onFiltersChange({ ...filters, ...patch })
  const days = DAY_OPTIONS.map((count) => ({ value: count, label: `${count} days` }))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <AdminButton
          size="sm"
          icon={SlidersHorizontal}
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          onClick={() => setExpanded((open) => !open)}
        >
          Filters
        </AdminButton>
        {chips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            aria-label={`Remove filter: ${chip.label}`}
            onClick={() => set(Object.fromEntries(chip.keys.map((key) => [key, undefined])))}
            className="inline-flex h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border border-admin-accent-border bg-admin-accent-soft px-2.5 text-xs font-medium text-admin-accent transition-colors hover:border-admin-accent max-sm:h-10"
          >
            <span className="truncate">{chip.label}</span>
            <X aria-hidden="true" className="size-3.5 shrink-0" />
          </button>
        ))}
        {chips.length > 0 && (
          <AdminButton size="sm" variant="ghost" onClick={onClear}>
            Clear all
          </AdminButton>
        )}
      </div>

      {expanded && (
        <div id={panelId} className="grid grid-cols-1 gap-4 rounded-xl border border-admin-border bg-admin-surface p-4 md:grid-cols-2">
          <div className="grid grid-cols-2 gap-4 md:col-span-2 md:grid-cols-3 lg:grid-cols-6">
            <SelectFilter
              label="Role"
              value={filters.role}
              onChange={(role) => set({ role: role as AdminUserFilters['role'] })}
              options={[
                { value: 'learner', label: 'Learners' },
                { value: 'admin', label: 'Admins' },
              ]}
            />
            <SelectFilter
              label="Course progress"
              value={filters.progress}
              onChange={(progress) => set({ progress: progress as AdminUserFilters['progress'] })}
              options={[
                { value: 'none', label: 'No lessons yet' },
                { value: 'started', label: 'Partly through' },
                { value: 'completed', label: 'Finished' },
              ]}
            />
            <SelectFilter
              label="Onboarding"
              value={filters.onboardingStatus}
              onChange={(status) => set({ onboardingStatus: status as AdminUserFilters['onboardingStatus'] })}
              options={[
                { value: 'completed', label: 'Finished' },
                { value: 'incomplete', label: 'Not finished' },
              ]}
            />
            <SelectFilter
              label="Level at least"
              value={filters.minLevel}
              onChange={(level) => set({ minLevel: level ? Number(level) : undefined })}
              options={LEVEL_THRESHOLDS.map(({ level, title }) => ({ value: level, label: `${level}, ${title}` }))}
            />
            <SelectFilter
              label="Active in the last"
              value={filters.activeLastDays ?? (filters.activity === 'active' ? 30 : undefined)}
              onChange={(count) => set({ activity: undefined, inactiveLastDays: undefined, activeLastDays: count ? Number(count) : undefined })}
              options={days}
            />
            <SelectFilter
              label="Not active for"
              value={filters.inactiveLastDays ?? (filters.activity === 'inactive' ? 30 : undefined)}
              onChange={(count) => set({ activity: undefined, activeLastDays: undefined, inactiveLastDays: count ? Number(count) : undefined })}
              options={days}
            />
          </div>
          <DateSpanFilter
            label="Joined"
            from={filters.joinedFrom}
            to={filters.joinedTo}
            onFromChange={(joinedFrom) => set({ joinedFrom })}
            onToChange={(joinedTo) => set({ joinedTo })}
          />
          <DateSpanFilter
            label="Last active"
            from={filters.activeFrom}
            to={filters.activeTo}
            onFromChange={(activeFrom) => set({ activeFrom })}
            onToChange={(activeTo) => set({ activeTo })}
          />
        </div>
      )}
    </div>
  )
}
