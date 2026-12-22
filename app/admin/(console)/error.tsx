'use client'

import React, { useEffect } from 'react'

import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { reportClientError } from '@/lib/monitoring/client-error-beacon'

/**
 * Admin console error boundary. Next.js 16.4 passes `retry`, which re-fetches and
 * re-renders the failed segment, and `reset`, which only re-renders it; `retry` is
 * preferred because a failed server fetch is the usual cause.
 */
export default function AdminConsoleError({
  error,
  retry,
  reset,
}: {
  error: Error & { digest?: string }
  retry?: () => void
  reset?: () => void
}) {
  useEffect(() => {
    console.error(error)
    reportClientError(error, 'admin')
  }, [error])

  return (
    <AdminErrorState
      title="This page could not be loaded"
      description="Try again. The rest of the console still works."
      error={error.digest && `Error ID: ${error.digest}`}
      onRetry={() => (retry ?? reset)?.()}
    />
  )
}
