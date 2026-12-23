import React from 'react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminRetryButton } from '@/components/admin/ui/AdminRetryButton'

/**
 * Sits above content that is only partly there: some numbers failed to load, the rest of
 * the page still works. When nothing loaded, use AdminErrorState instead.
 */
export function AdminLoadWarning({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <AdminAlert
      variant="warning"
      announce
      title={message}
      action={<AdminRetryButton onRetry={onRetry} />}
    />
  )
}
