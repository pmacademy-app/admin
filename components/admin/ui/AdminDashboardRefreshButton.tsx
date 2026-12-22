'use client'

import React, { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { apiPost } from '@/lib/api/client'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'

const MIN_SPIN_MS = 600

/** Why the cache could not be cleared, for the toast and the screen-reader status. */
function failureMessage(status: number): string {
  if (status === 429) return 'Too many refreshes. These numbers are up to 90 seconds old. Try again in a minute.'
  return 'The numbers could not be refreshed. They may be up to 90 seconds old.'
}

/**
 * Drops the cached dashboard sections (tag `admin-dashboard`) and re-renders the page,
 * so the numbers are fresh rather than up to 90s old. If the revalidate call fails the
 * page still refreshes, showing whatever the cache holds, and the admin is told so.
 */
export function AdminDashboardRefreshButton() {
  const router = useRouter()
  const [posting, setPosting] = useState(false)
  const [isPending, startTransition] = useTransition()
  const refreshing = posting || isPending
  const { toast } = useAdminToast()
  // null until the first refresh; then the failure text, or '' for a clean one.
  const [lastFailure, setLastFailure] = useState<string | null>(null)
  const announcement = refreshing ? 'Refreshing' : lastFailure === null ? '' : lastFailure || 'Updated'

  const handleRefresh = async () => {
    if (refreshing) return
    setPosting(true)
    const started = Date.now()
    const result = await apiPost('/api/admin/cache/revalidate', { tag: 'admin-dashboard' })
    if (result.ok) {
      setLastFailure('')
    } else {
      console.warn('[AdminDashboardRefreshButton] cache revalidate failed:', result.error.code)
      const message = failureMessage(result.error.status)
      setLastFailure(message)
      toast(message, 'error')
    }
    startTransition(() => {
      router.refresh()
    })
    // Keep the spin visible briefly so a fast refresh still reads as feedback.
    const remaining = MIN_SPIN_MS - (Date.now() - started)
    setTimeout(() => setPosting(false), Math.max(0, remaining))
  }

  return (
    <>
      <AdminButton
        size="icon"
        icon={RefreshCw}
        busy={refreshing}
        onClick={handleRefresh}
        aria-label="Refresh numbers"
      />
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </>
  )
}
