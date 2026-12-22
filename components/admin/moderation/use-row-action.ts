'use client'

import { useState } from 'react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import type { ApiResult } from '@/lib/api/client'

/** The item is gone, or someone else changed it first: what is on screen is out of date. */
const isOutOfDate = (status: number) => status === 404 || status === 409

/**
 * Saves one change to one row and says how it went. The list is read again after a success, and
 * also when the server says the row on screen is out of date.
 */
export function useRowAction(refresh: () => void) {
  const { toast } = useAdminToast()
  const [busyId, setBusyId] = useState<string | null>(null)

  const run = async <T>(id: string, request: Promise<ApiResult<T>>, success: string): Promise<ApiResult<T>> => {
    setBusyId(id)
    const result = await request
    setBusyId(null)
    if (result.ok) toast(success, 'success')
    else toast(result.error.message, 'error')
    if (result.ok || isOutOfDate(result.error.status)) refresh()
    return result
  }

  return { busyId, run }
}
