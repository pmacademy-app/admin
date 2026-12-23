import React from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Use on a `<Link>` that should look like a button; use `AdminButton` for real buttons. */
export const adminButtonClass = cva(
  'inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:active:scale-100',
  {
    variants: {
      variant: {
        primary: 'border-transparent bg-admin-accent text-admin-accent-fg hover:bg-admin-accent/90',
        secondary:
          'border-admin-border-strong bg-admin-surface text-admin-fg hover:bg-admin-surface-raised',
        danger: 'border-transparent bg-admin-danger text-white hover:bg-admin-danger/90',
        ghost:
          'border-transparent bg-transparent text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg',
      },
      size: {
        sm: 'h-8 px-3 text-xs max-sm:h-10',
        md: 'h-9 px-4 text-sm max-sm:h-10',
        icon: 'size-9 max-sm:size-10',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  }
)

export interface AdminButtonProps
  extends Omit<ButtonPrimitive.Props, 'className'>,
    VariantProps<typeof adminButtonClass> {
  /** Leading icon. The spinner takes its place while busy, so the width does not jump. */
  icon?: React.ElementType
  /** Shows a spinner and ignores clicks. The button keeps focus, unlike `disabled`. */
  busy?: boolean
  /** For a button that goes off when it is pressed, such as Save. The keyboard stays on it. */
  keepsFocus?: boolean
  className?: string
}

/** The console's button: primary, secondary, danger or ghost, with a busy state. */
export function AdminButton({
  variant,
  size,
  icon: Icon,
  busy = false,
  keepsFocus = false,
  disabled,
  className,
  children,
  ...props
}: AdminButtonProps) {
  const LeadingIcon = busy ? Loader2 : Icon
  return (
    <ButtonPrimitive
      {...props}
      disabled={disabled || busy}
      focusableWhenDisabled={busy || keepsFocus}
      aria-busy={busy || undefined}
      className={cn(adminButtonClass({ variant, size }), className)}
    >
      {LeadingIcon && (
        <LeadingIcon aria-hidden="true" className={cn('size-4 shrink-0', busy && 'animate-spin')} />
      )}
      {children}
    </ButtonPrimitive>
  )
}
