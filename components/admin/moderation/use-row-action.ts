'use client'

import { useState } from 'react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import type { ApiResult } from '@/lib/api/client'

/** The item is gone, or someone else changed it first: what is on screen is out of date. */
export const isOutOfDate = (result: ApiResult<unknown>) =>
  !result.ok && (result.error.status === 404 || result.error.status === 409)

/**
 * Saves one change to one row and says how it went. The list is read again after a success, and
 * also when the server says the row on screen is out of date.
 */
export function useRowAction(refresh: () => void) {
  const { toast } = useAdminToast()
  const [busyId, setBusyId] = useState<string | null>(null)

  const run = async <T>(
    id: string,
    request: Promise<ApiResult<T>>,
    /** What to say, which can depend on what the server answered. */
    success: string | ((answer: T) => string)
  ): Promise<ApiResult<T>> => {
    setBusyId(id)
    const result = await request
    setBusyId(null)
    if (result.ok) toast(typeof success === 'string' ? success : success(result.data), 'success')
    else toast(result.error.message, 'error')
    if (result.ok || isOutOfDate(result)) refresh()
    return result
  }

  return { busyId, run }
}
