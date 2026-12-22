'use client'

import { useEffect } from 'react'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { reportClientError } from '@/lib/monitoring/client-error-beacon'

/** Next.js passes `retry`, which reads the page again, and `reset`, which only draws it again. */
export default function AdminCommunicationsError({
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
    reportClientError(error, 'communications')
  }, [error])

  return (
    <AdminErrorState
      title="Communications could not be loaded"
      description="Try again. The rest of the console still works."
      error={error.digest && `Error ID: ${error.digest}`}
      onRetry={() => (retry ?? reset)?.()}
    />
  )
}
