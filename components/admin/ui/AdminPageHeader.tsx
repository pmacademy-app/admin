import React from 'react'
import { cn } from '@/lib/utils'

export interface AdminPageHeaderProps {
  title: string
  description?: string
  icon?: React.ElementType
  iconColor?: string
  actions?: React.ReactNode
  className?: string
}

export function AdminPageHeader({
  title,
  description,
  icon: Icon,
  iconColor = 'text-admin-accent',
  actions,
  className,
}: AdminPageHeaderProps) {
  return (
    <div className={cn('flex flex-col justify-between gap-4 border-b border-admin-border pb-5 md:flex-row md:items-center', className)}>
      <div className="min-w-0 space-y-1">
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-admin-fg">
          {Icon && (
            <span className={cn('shrink-0 rounded-md bg-current/10 p-1.5', iconColor)}>
              <Icon aria-hidden="true" className="size-5" />
            </span>
          )}
          <span className="min-w-0 text-balance">{title}</span>
        </h1>
        {description && <p className="max-w-prose text-sm text-admin-fg-muted">{description}</p>}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 self-start md:shrink-0 md:self-auto">
          {actions}
        </div>
      )}
    </div>
  )
}
