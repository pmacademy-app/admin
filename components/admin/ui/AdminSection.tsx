import React from 'react'
import { cn } from '@/lib/utils'

export interface AdminSectionProps {
  title: string
  /** One line under the title, when the title alone does not say enough. */
  description?: string
  icon?: React.ElementType
  iconColor?: string
  /** Right-aligned text, e.g. "Daily". */
  meta?: React.ReactNode
  /** Right-aligned buttons or switches. */
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  bodyClassName?: string
}

/** The console's card: a titled panel with an optional icon, meta text and actions. */
export function AdminSection({
  title,
  description,
  icon: Icon,
  iconColor = 'text-admin-accent',
  meta,
  actions,
  children,
  className,
  bodyClassName,
}: AdminSectionProps) {
  return (
    <section
      className={cn(
        'min-w-0 rounded-xl border border-admin-border bg-admin-surface p-4 shadow-card sm:p-5',
        className
      )}
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-admin-border pb-3.5">
        <div className="min-w-0">
          <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-admin-fg">
            {Icon && <Icon aria-hidden="true" className={cn('size-4 shrink-0', iconColor)} />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
          </h2>
          {description && <p className="mt-0.5 text-xs text-admin-fg-muted">{description}</p>}
        </div>
        {(actions || meta) && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {actions}
            {meta && <span className="min-w-0 text-xs tabular-nums text-admin-fg-muted">{meta}</span>}
          </div>
        )}
      </header>
      <div className={cn('space-y-4', bodyClassName)}>{children}</div>
    </section>
  )
}
