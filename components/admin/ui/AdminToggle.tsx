'use client'

import * as React from 'react'
import { useAdminFieldControl } from '@/components/admin/ui/AdminField'
import { cn } from '@/lib/utils'

export interface AdminToggleProps {
  /** Leave out, and use `defaultPressed`, for a switch that keeps its own state. */
  pressed?: boolean
  defaultPressed?: boolean
  onPressedChange?: (pressed: boolean) => void
  disabled?: boolean
  /** The change is being saved: the switch shows it and ignores further presses. */
  busy?: boolean
  id?: string
  className?: string
  /** Not needed inside an AdminField, or when a `<label htmlFor>` points at `id`. */
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}

/** An on or off switch. Name the setting, not the action: "Maintenance mode". */
export function AdminToggle({
  pressed,
  defaultPressed = false,
  onPressedChange,
  disabled = false,
  busy = false,
  id,
  className,
  'aria-describedby': describedBy,
  ...labelling
}: AdminToggleProps) {
  const [ownPressed, setOwnPressed] = React.useState(defaultPressed)
  const field = useAdminFieldControl()
  const isOn = pressed ?? ownPressed

  const handleClick = () => {
    if (busy) return
    setOwnPressed(!isOn)
    onPressedChange?.(!isOn)
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      disabled={disabled}
      onClick={handleClick}
      id={id ?? field.id}
      aria-describedby={describedBy ?? field['aria-describedby']}
      {...labelling}
      className={cn(
        // The pseudo-element makes the area to press 40px high without a bigger switch.
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 before:absolute before:-inset-2',
        isOn ? 'bg-admin-accent' : 'bg-admin-control',
        'disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-70',
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none size-5 rounded-full bg-white shadow-card transition-[translate] duration-150 ease-out',
          isOn ? 'translate-x-5.5' : 'translate-x-0.5'
        )}
      />
    </button>
  )
}
