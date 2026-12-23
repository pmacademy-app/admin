'use client'

import * as React from 'react'
import { AdminInput } from '@/components/admin/ui/AdminControls'

export interface NumberInputProps extends Omit<React.ComponentProps<typeof AdminInput>, 'type'> {
  /** Shown under the field. Inside an AdminField, give the error to the field instead. */
  error?: string
}

/** A number field. */
export function NumberInput({ error, 'aria-describedby': describedBy, ...props }: NumberInputProps) {
  const errorId = React.useId()

  return (
    <div className="w-full">
      <AdminInput
        step={1}
        inputMode="decimal"
        {...props}
        type="number"
        aria-invalid={Boolean(error)}
        aria-describedby={[describedBy, error && errorId].filter(Boolean).join(' ') || undefined}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-admin-danger">
          {error}
        </p>
      )}
    </div>
  )
}
