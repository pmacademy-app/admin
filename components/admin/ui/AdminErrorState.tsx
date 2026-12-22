import React from 'react'
import { AlertTriangle } from 'lucide-react'
import { AdminRetryButton } from '@/components/admin/ui/AdminRetryButton'
import { ADMIN_TONES } from '@/components/admin/ui/tones'
import { cn } from '@/lib/utils'

export interface AdminErrorStateProps {
  title?: string
  description?: string
  /** What the server said, shown under the description. */
  error?: string | null
  /** Defaults to reloading the current page's data. */
  onRetry?: () => void
  className?: string
}

/** Stands in for content that failed to load. Read out when it appears; always offers a retry. */
export function AdminErrorState({
  title = 'This could not be loaded',
  description = 'Check your connection, then try again.',
  error,
  onRetry,
  className,
}: AdminErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border px-6 py-12 text-center',
        ADMIN_TONES.danger.surface,
        className
      )}
    >
      <AlertTriangle aria-hidden="true" className="size-6 text-admin-danger" />
      <div className="space-y-1">
        <p className="text-sm font-semibold text-admin-fg">{title}</p>
        <p className="mx-auto max-w-sm text-xs leading-relaxed text-admin-fg-muted">{description}</p>
        {error && (
          <p className="mx-auto max-w-md pt-1 text-xs text-admin-danger [overflow-wrap:anywhere]">{error}</p>
        )}
      </div>
      <AdminRetryButton onRetry={onRetry} />
    </div>
  )
}
