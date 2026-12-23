'use client'

import React, { useEffect } from 'react'

import { AdminStandalonePage } from '@/components/admin/shell/AdminStandalonePage'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { reportClientError } from '@/lib/monitoring/client-error-beacon'

/**
 * Root segment error boundary: catches what the console boundary does not (the console
 * layout itself, the login and access-denied pages, the root page).
 *
 * Next.js 16.4 passes `retry` (re-fetch and re-render) and `reset` (re-render only).
 */
export default function RootError({
  error,
  retry,
  reset,
}: {
  error: unknown
  retry?: () => void
  reset?: () => void
}) {
  useEffect(() => {
    console.error(error)
    reportClientError(error, 'root')
  }, [error])

  const digest =
    error && typeof error === 'object' && typeof (error as { digest?: unknown }).digest === 'string'
      ? (error as { digest: string }).digest
      : undefined

  return (
    <div role="alert">
      <AdminStandalonePage
        title="This page could not be loaded"
        description="Try again. If it keeps happening, check that you are online or come back in a few minutes."
        errorId={digest}
      >
        <AdminButton variant="primary" onClick={() => (retry ?? reset)?.()}>
          Try again
        </AdminButton>
      </AdminStandalonePage>
    </div>
  )
}
