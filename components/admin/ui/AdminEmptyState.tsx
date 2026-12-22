import React from 'react'
import { Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface AdminEmptyStateProps {
  icon?: React.ElementType
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}

/** Shown when a list loaded fine and has nothing in it. For a failed load use AdminErrorState. */
export function AdminEmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: AdminEmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-admin-border-strong bg-admin-surface px-6 py-12 text-center',
        className
      )}
    >
      <span className="rounded-lg bg-admin-surface-raised p-2.5">
        <Icon aria-hidden="true" className="size-5 text-admin-fg-subtle" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-admin-fg">{title}</p>
        {description && (
          <p className="mx-auto max-w-sm text-xs leading-relaxed text-admin-fg-muted">{description}</p>
        )}
      </div>
      {action}
    </div>
  )
}
