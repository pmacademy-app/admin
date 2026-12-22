'use client'

import React from 'react'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminToggle } from '@/components/admin/ui/AdminToggle'
import { optionError } from '@/components/admin/settings/onboarding-options'
import type { OnboardingFieldOption } from '@/lib/admin/types'

interface OnboardingOptionCardProps {
  option: OnboardingFieldOption
  position: number
  total: number
  disabled: boolean
  /** Puts the cursor in the label of an option that was just added. */
  autoFocus: boolean
  onChange: (change: Partial<OnboardingFieldOption>) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}

/** One choice on the onboarding screen: its texts, its place in the list and whether it shows. */
export function OnboardingOptionCard({
  option,
  position,
  total,
  disabled,
  autoFocus,
  onChange,
  onMove,
  onRemove,
}: OnboardingOptionCardProps) {
  const name = option.label.trim() || `choice ${position}`

  return (
    <li
      aria-label={`Choice ${position} of ${total}`}
      className="space-y-3 rounded-lg border border-admin-border bg-admin-surface-raised/40 p-3 sm:p-4"
    >
      <div className="flex items-center sm:gap-x-1">
        <span className="mr-auto text-xs font-semibold tabular-nums text-admin-fg-muted">Choice {position}</span>
        <label className="mr-2 flex cursor-pointer items-center gap-2 text-xs text-admin-fg-muted">
          <span aria-hidden="true">Shown</span>
          <AdminToggle
            pressed={option.enabled !== false}
            onPressedChange={(enabled) => onChange({ enabled })}
            disabled={disabled}
            aria-label={`Show ${name}`}
          />
        </label>
        <AdminButton
          variant="ghost"
          size="icon"
          icon={ArrowUp}
          aria-label={`Move ${name} up`}
          disabled={disabled || position === 1}
          onClick={() => onMove(-1)}
        />
        <AdminButton
          variant="ghost"
          size="icon"
          icon={ArrowDown}
          aria-label={`Move ${name} down`}
          disabled={disabled || position === total}
          onClick={() => onMove(1)}
        />
        <AdminButton
          variant="ghost"
          size="icon"
          icon={Trash2}
          aria-label={`Remove ${name}`}
          disabled={disabled || total === 1}
          onClick={onRemove}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <AdminField label="Label" required error={optionError('label', option.label)}>
          <AdminInput
            value={option.label}
            onChange={(event) => onChange({ label: event.target.value })}
            disabled={disabled}
            autoFocus={autoFocus}
          />
        </AdminField>
        <AdminField label="Badge" error={optionError('badge', option.badge ?? '')}>
          <AdminInput
            value={option.badge ?? ''}
            onChange={(event) => onChange({ badge: event.target.value })}
            disabled={disabled}
          />
        </AdminField>
      </div>
      <AdminField label="Description" error={optionError('description', option.description ?? '')}>
        <AdminTextarea
          rows={2}
          value={option.description ?? ''}
          onChange={(event) => onChange({ description: event.target.value })}
          disabled={disabled}
        />
      </AdminField>
    </li>
  )
}
