'use client'

import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminDatePicker } from '@/components/admin/ui/AdminDatePicker'
import { AdminField } from '@/components/admin/ui/AdminField'
import { CheckChips, type ChoiceOption } from '@/components/admin/communications/Choices'
import type { AdminUserFilters } from '@/lib/admin/types'

/** The answers of the learner site's onboarding. The values are stored, so they cannot change here. */
const EXPERIENCE: ChoiceOption<string>[] = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'learning', label: 'Learning PM' },
  { value: 'working', label: 'Working in product' },
  { value: 'experienced', label: 'Experienced PM' },
]
const GOALS: ChoiceOption<string>[] = [
  { value: 'become_pm', label: 'Become a PM' },
  { value: 'transition_pm', label: 'Move into PM' },
  { value: 'grow_career', label: 'Grow in a PM career' },
  { value: 'build_skills', label: 'Build practical skills' },
  { value: 'explore_pm', label: 'Explore PM' },
]
const TOPICS: ChoiceOption<string>[] = [
  { value: 'discovery', label: 'Discovery' },
  { value: 'user_research', label: 'User research' },
  { value: 'strategy', label: 'Strategy' },
  { value: 'roadmapping', label: 'Roadmapping' },
  { value: 'prioritization', label: 'Prioritization' },
  { value: 'metrics', label: 'Metrics' },
  { value: 'prds', label: 'PRDs' },
  { value: 'agile', label: 'Agile' },
  { value: 'stakeholders', label: 'Stakeholders' },
  { value: 'launch', label: 'Launch' },
]
const PREFERENCES: ChoiceOption<string>[] = [
  { value: 'structured', label: 'Structured learning' },
  { value: 'hands_on', label: 'Hands-on practice' },
  { value: 'case_studies', label: 'Case studies' },
]
const DAY_STEPS = [7, 14, 30, 60, 90]

export interface AudienceFiltersProps {
  filters: AdminUserFilters
  onChange: (filters: AdminUserFilters) => void
  /** Offers "has already received" filters. Email only. */
  templates?: ReadonlyArray<{ key: string; name: string }>
}

const FilterSelect = ({
  label,
  hint,
  value,
  onPick,
  anyLabel,
  options,
}: {
  label: string
  hint?: string
  value: string | number | undefined
  /** `undefined` takes the filter away. */
  onPick: (value: string | undefined) => void
  anyLabel: string
  options: ReadonlyArray<{ value: string | number; label: string }>
}) => (
  <AdminField label={label} hint={hint}>
    <AdminSelect value={value ?? ''} onChange={(event) => onPick(event.target.value || undefined)}>
      <option value="">{anyLabel}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </AdminSelect>
  </AdminField>
)

function DateRange({
  legend,
  from,
  to,
  onChange,
}: {
  legend: string
  from: string | undefined
  to: string | undefined
  onChange: (range: { from: string | undefined; to: string | undefined }) => void
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold text-admin-fg">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        <AdminDatePicker
          aria-label={`${legend}, from`}
          value={from ?? ''}
          max={to}
          onValueChange={(value) => onChange({ from: value || undefined, to })}
        />
        <AdminDatePicker
          aria-label={`${legend}, to`}
          value={to ?? ''}
          min={from}
          onValueChange={(value) => onChange({ from, to: value || undefined })}
        />
      </div>
    </fieldset>
  )
}

const grid = 'grid gap-4 sm:grid-cols-2'

/** The rarely used filters: onboarding answers, role, and email history. */
function MoreFilters({ filters, onChange, templates }: AudienceFiltersProps) {
  const set = (changes: Partial<AdminUserFilters>) => onChange({ ...filters, ...changes })
  const setList = (name: 'experienceLevels' | 'goals' | 'topics') => (values: string[]) =>
    set({ [name]: values.length > 0 ? values : undefined })
  const templateOptions = (templates ?? []).map(({ key, name }) => ({ value: key, label: name }))

  return (
    <div className="space-y-4 border-t border-admin-border p-4">
      <div className={grid}>
        <FilterSelect
          label="Account type"
          value={filters.role}
          onPick={(value) => set({ role: value as AdminUserFilters['role'] })}
          anyLabel="Learners and admins"
          options={[
            { value: 'learner', label: 'Learners only' },
            { value: 'admin', label: 'Admins only' },
          ]}
        />
        <FilterSelect
          label="Prefers to learn by"
          value={filters.learningPreference}
          onPick={(value) => set({ learningPreference: value })}
          anyLabel="Any way"
          options={PREFERENCES}
        />
        <DateRange
          legend="Last active between"
          from={filters.activeFrom}
          to={filters.activeTo}
          onChange={({ from, to }) => set({ activeFrom: from, activeTo: to })}
        />
      </div>
      <CheckChips
        legend="Experience"
        options={EXPERIENCE}
        values={filters.experienceLevels ?? []}
        onChange={setList('experienceLevels')}
      />
      <CheckChips legend="Goal" options={GOALS} values={filters.goals ?? []} onChange={setList('goals')} />
      <CheckChips legend="Interested in" options={TOPICS} values={filters.topics ?? []} onChange={setList('topics')} />
      {templates && (
        <>
          <div className={grid}>
            <FilterSelect
              label="Leave out people who received"
              value={filters.excludeIfReceivedTemplate}
              onPick={(value) => set({ excludeIfReceivedTemplate: value })}
              anyLabel="Do not leave anyone out"
              options={templateOptions}
            />
            <FilterSelect
              label="Only people who received"
              value={filters.onlyIfReceivedTemplate}
              onPick={(value) => set({ onlyIfReceivedTemplate: value })}
              anyLabel="Does not matter"
              options={templateOptions}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-admin-fg max-sm:min-h-10">
            <input
              type="checkbox"
              checked={Boolean(filters.marketingEmailOptIn)}
              onChange={(event) => set({ marketingEmailOptIn: event.target.checked || undefined })}
              className="size-4 shrink-0 cursor-pointer accent-admin-accent"
            />
            Only people who said yes to marketing email
          </label>
        </>
      )}
    </div>
  )
}

/** Narrows down who gets a message. Every filter that is set has to match. */
export function AudienceFilters({ filters, onChange, templates }: AudienceFiltersProps) {
  const set = (changes: Partial<AdminUserFilters>) => onChange({ ...filters, ...changes })
  const days = (value: string | undefined) => (value ? Number(value) : undefined)

  return (
    <div className="space-y-4">
      <div className={grid}>
        <FilterSelect
          label="Lesson progress"
          value={filters.progress}
          onPick={(value) => set({ progress: value as AdminUserFilters['progress'] })}
          anyLabel="Any progress"
          options={[
            { value: 'none', label: 'Has not finished a lesson' },
            { value: 'started', label: 'Finished some lessons' },
            { value: 'completed', label: 'Finished the whole course' },
          ]}
        />
        <FilterSelect
          label="Email address"
          value={filters.verification}
          onPick={(value) => set({ verification: value as AdminUserFilters['verification'] })}
          anyLabel="Verified or not"
          options={[
            { value: 'verified', label: 'Verified' },
            { value: 'unverified', label: 'Not verified' },
          ]}
        />
        <FilterSelect
          label="Active in the last"
          value={filters.activeLastDays}
          onPick={(value) => set({ activeLastDays: days(value), inactiveLastDays: undefined })}
          anyLabel="Any time"
          options={DAY_STEPS.map((step) => ({ value: step, label: `${step} days` }))}
        />
        <FilterSelect
          label="Not active for at least"
          hint="Only people who were active before."
          value={filters.inactiveLastDays}
          onPick={(value) => set({ inactiveLastDays: days(value), activeLastDays: undefined })}
          anyLabel="Does not matter"
          options={DAY_STEPS.map((step) => ({ value: step, label: `${step} days` }))}
        />
        <DateRange
          legend="Joined between"
          from={filters.joinedFrom}
          to={filters.joinedTo}
          onChange={({ from, to }) => set({ joinedFrom: from, joinedTo: to })}
        />
        <FilterSelect
          label="Onboarding questions"
          value={filters.onboardingStatus}
          onPick={(value) => set({ onboardingStatus: value as AdminUserFilters['onboardingStatus'] })}
          anyLabel="Answered or not"
          options={[
            { value: 'completed', label: 'Answered' },
            { value: 'incomplete', label: 'Not answered' },
          ]}
        />
      </div>
      <details className="group rounded-lg border border-admin-border">
        <summary className="flex min-h-10 cursor-pointer items-center rounded-lg px-4 text-xs font-semibold text-admin-fg transition-colors hover:bg-admin-surface-raised">
          More filters
          <ChevronDown aria-hidden="true" className="ml-auto size-4 text-admin-fg-subtle group-open:rotate-180" />
        </summary>
        <MoreFilters filters={filters} onChange={onChange} templates={templates} />
      </details>
    </div>
  )
}
