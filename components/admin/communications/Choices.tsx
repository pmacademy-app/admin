'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

const boxClass =
  'cursor-pointer border border-admin-border-strong bg-admin-surface transition-colors hover:bg-admin-surface-raised has-checked:border-admin-accent has-checked:bg-admin-accent-soft has-disabled:cursor-not-allowed has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-admin-accent'

export interface ChoiceOption<Value extends string> {
  value: Value
  label: string
  /** What picking it means. */
  hint?: string
  disabled?: boolean
}

/** Pick one of a few, with room to say what each one does. */
export function RadioCards<Value extends string>({
  legend,
  options,
  value,
  onChange,
  className,
}: {
  legend: string
  options: ReadonlyArray<ChoiceOption<Value>>
  value: Value
  onChange: (value: Value) => void
  className?: string
}) {
  const name = React.useId()
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold text-admin-fg">{legend}</legend>
      <div className={cn('grid gap-2 sm:grid-cols-3', className)}>
        {options.map((option) => (
          <label key={option.value} className={cn(boxClass, 'flex items-start gap-2.5 rounded-lg px-3 py-2.5')}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              className="mt-0.5 size-4 shrink-0 accent-admin-accent outline-none"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-admin-fg">{option.label}</span>
              {option.hint && (
                <span className="mt-0.5 block text-xs leading-relaxed text-admin-fg-muted">{option.hint}</span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Pick any number of short options. None picked means no filter. */
export function CheckChips({
  legend,
  options,
  values,
  onChange,
}: {
  legend: string
  options: ReadonlyArray<ChoiceOption<string>>
  values: readonly string[]
  onChange: (values: string[]) => void
}) {
  const toggle = (value: string) =>
    onChange(values.includes(value) ? values.filter((picked) => picked !== value) : [...values, value])

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold text-admin-fg">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              boxClass,
              'inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-admin-fg-muted has-checked:text-admin-accent max-sm:h-10'
            )}
          >
            <input
              type="checkbox"
              checked={values.includes(option.value)}
              onChange={() => toggle(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
