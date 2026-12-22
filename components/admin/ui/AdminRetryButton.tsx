'use client'

import React, { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AdminButton } from '@/components/admin/ui/AdminButton'

/**
 * Loads the failed data again. By default it re-runs the current server page, so pages
 * and server-rendered error states can use it without a handler of their own.
 */
export function AdminRetryButton({
  label = 'Try again',
  onRetry,
}: {
  label?: string
  onRetry?: () => void
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  return (
    <AdminButton
      size="sm"
      busy={pending}
      onClick={onRetry ?? (() => startTransition(() => router.refresh()))}
    >
      {label}
    </AdminButton>
  )
}
