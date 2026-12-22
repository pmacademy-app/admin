'use client'

import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { ChevronDown } from 'lucide-react'
import { useAdminFieldControl } from '@/components/admin/ui/AdminField'
import { cn } from '@/lib/utils'

/** The look of every text field in the console. Use the components below where you can. */
export const adminControlClass = cva(
  'w-full min-w-0 rounded-lg border border-admin-control bg-admin-surface text-admin-fg transition-colors placeholder:text-admin-fg-subtle hover:border-admin-fg-subtle disabled:cursor-not-allowed disabled:border-admin-border-strong disabled:bg-admin-surface-raised disabled:text-admin-fg-muted [&[readonly]]:bg-admin-surface-raised aria-invalid:border-admin-danger',
  {
    variants: {
      controlSize: {
        sm: 'h-8 px-2.5 text-xs max-sm:h-10',
        md: 'h-9 px-3 text-sm max-sm:h-10',
      },
    },
    defaultVariants: { controlSize: 'md' },
  }
)

type ControlSize = VariantProps<typeof adminControlClass>

/** The control's own props win, but it never hides the field's error or description. */
function useControlProps<P extends React.AriaAttributes & { id?: string }>(props: P): P {
  const field = useAdminFieldControl()
  const describedBy = [field['aria-describedby'], props['aria-describedby']].filter(Boolean).join(' ')
  return {
    ...field,
    ...props,
    'aria-invalid': field['aria-invalid'] ?? props['aria-invalid'],
    'aria-describedby': describedBy || undefined,
  }
}

export function AdminInput({
  className,
  controlSize,
  ...props
}: React.ComponentProps<'input'> & ControlSize) {
  return <input {...useControlProps(props)} className={cn(adminControlClass({ controlSize }), className)} />
}

export function AdminTextarea({ className, rows = 4, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      rows={rows}
      {...useControlProps(props)}
      className={cn(adminControlClass(), 'h-auto resize-y py-2 leading-relaxed max-sm:h-auto', className)}
    />
  )
}

/** A native select, so phones show their own picker. `className` sizes the outer box. */
export function AdminSelect({
  className,
  controlSize,
  ...props
}: React.ComponentProps<'select'> & ControlSize) {
  return (
    <span className={cn('relative block min-w-0', className)}>
      <select
        {...useControlProps(props)}
        className={cn(adminControlClass({ controlSize }), 'cursor-pointer appearance-none truncate pr-9')}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-admin-fg-muted"
      />
    </span>
  )
}
