'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

/** What ties a control to its label, hint and error. Spread it on a control of your own. */
export interface AdminFieldControl {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: true
  'aria-required'?: true
}

const AdminFieldContext = React.createContext<AdminFieldControl>({})

/** For controls in the kit: the wiring of the field around them, or nothing outside one. */
export function useAdminFieldControl(): AdminFieldControl {
  return React.useContext(AdminFieldContext)
}

export interface AdminFieldProps {
  label: React.ReactNode
  /** How to fill it in. Stays visible next to an error. */
  hint?: React.ReactNode
  /** What is wrong and how to fix it. Marks the control as invalid. */
  error?: React.ReactNode
  required?: boolean
  /** Keeps the label for screen readers only, when the layout already says what this is. */
  hideLabel?: boolean
  /** Id for the control. Generated when left out. */
  id?: string
  className?: string
  /**
   * One control. The kit's own controls pick up the wiring by themselves; for anything else
   * pass a function and spread its argument: `{(control) => <input {...control} />}`.
   */
  children: React.ReactNode | ((control: AdminFieldControl) => React.ReactNode)
}

/** Label, hint and error around one form control. */
export function AdminField({
  label,
  hint,
  error,
  required = false,
  hideLabel = false,
  id,
  className,
  children,
}: AdminFieldProps) {
  const generatedId = React.useId()
  const controlId = id ?? generatedId
  const hintId = `${controlId}-hint`
  const errorId = `${controlId}-error`

  const control: AdminFieldControl = {
    id: controlId,
    'aria-describedby': [error && errorId, hint && hintId].filter(Boolean).join(' ') || undefined,
    'aria-invalid': error ? true : undefined,
    'aria-required': required || undefined,
  }

  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label
        htmlFor={controlId}
        className={hideLabel ? 'sr-only' : 'block text-xs font-semibold text-admin-fg'}
      >
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-admin-danger">
            *
          </span>
        )}
      </label>
      <AdminFieldContext.Provider value={control}>
        {typeof children === 'function' ? children(control) : children}
      </AdminFieldContext.Provider>
      {hint && (
        <p id={hintId} className="text-xs leading-relaxed text-admin-fg-muted">
          {hint}
        </p>
      )}
      {/*
        Always there, so a message that appears later is read out. While it is empty it takes
        back the gap above it, so the field ends at its control and lines up with a button.
      */}
      <div aria-live="polite" className="empty:-mt-1.5">
        {error && (
          <p id={errorId} className="text-xs font-medium leading-relaxed text-admin-danger">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
