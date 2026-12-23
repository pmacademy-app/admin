'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { apiPost } from '@/lib/api/client'

/**
 * Reads the health data again. The server keeps it for 30 seconds under the console's shell
 * tag, so without dropping that first a refresh would show the same answer. When it cannot be
 * dropped the page is at most that old, and still says when it was checked.
 */
export function useRefreshHealth() {
  const router = useRouter()
  const [posting, setPosting] = React.useState(false)
  const [isPending, startTransition] = React.useTransition()

  const refresh = async () => {
    setPosting(true)
    await apiPost('/api/admin/cache/revalidate', { tag: 'admin-shell' })
    startTransition(() => router.refresh())
    setPosting(false)
  }

  return { refresh, isRefreshing: posting || isPending }
}
