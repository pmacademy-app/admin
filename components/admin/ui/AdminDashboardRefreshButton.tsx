'use client'

import React, { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { apiPost } from '@/lib/api/client'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'

const MIN_SPIN_MS = 600

/** Why the cache could not be cleared, for the toast and the screen-reader status. */
function failureMessage(status: number, maxAge: string): string {
  if (status === 429) return `Too many refreshes. These numbers are up to ${maxAge} old. Try again in a minute.`
  return `The numbers could not be refreshed. They may be up to ${maxAge} old.`
}

/** "Needs attention" and the system status sit on the dashboard but come from the shell's cache. */
const DASHBOARD_TAGS = ['admin-dashboard', 'admin-shell']

/**
 * Drops the cached numbers of a page (the dashboard's by default) and renders it again, so they
 * are fresh rather than up to `maxAge` old. If the revalidate call fails the
 * page still refreshes, showing whatever the cache holds, and the admin is told so.
 */
export function AdminDashboardRefreshButton({
  tag = DASHBOARD_TAGS,
  maxAge = '90 seconds',
}: {
  /** The caches the page reads: tags that `/api/admin/cache/revalidate` accepts. */
  tag?: string | readonly string[]
  /** How long that cache keeps its numbers, in words. */
  maxAge?: string
}) {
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
    const results = await Promise.all(
      [tag].flat().map((name) => apiPost('/api/admin/cache/revalidate', { tag: name }))
    )
    const failed = results.find((result) => !result.ok)
    if (!failed) {
      setLastFailure('')
    } else {
      console.warn('[AdminDashboardRefreshButton] cache revalidate failed:', failed.error.code)
      const message = failureMessage(failed.error.status, maxAge)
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
