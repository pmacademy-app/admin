'use client'

import * as React from 'react'
import { apiPatch, type ApiResult } from '@/lib/api/client'

/**
 * Saves a form as a draft before it is sent. A second try after a failed send changes the draft
 * that is already there, so nothing is created twice.
 */
export function useSavedDraft<Body extends object>(
  route: string,
  /** Creates the draft and answers with its id. */
  create: (body: Body) => Promise<ApiResult<string>>
) {
  const [saved, setSaved] = React.useState<{ id: string; content: string } | null>(null)

  const save = async (body: Body): Promise<ApiResult<string>> => {
    const content = JSON.stringify(body)
    if (saved?.content === content) return { ok: true, data: saved.id, status: 200 }

    let result: ApiResult<string>
    if (saved) {
      const change = await apiPatch<unknown>(`${route}/${saved.id}`, body)
      result = change.ok ? { ...change, data: saved.id } : change
    } else {
      result = await create(body)
    }
    if (result.ok) setSaved({ id: result.data, content })
    return result
  }

  return { isSaved: saved !== null, save }
}

/** Marks the error of a send or a schedule that came after saving, so it says that the draft exists. */
export function afterSaving<T>(result: ApiResult<T>): ApiResult<T> {
  if (result.ok) return result
  return { ok: false, error: { ...result.error, message: `Saved as a draft. ${result.error.message}` } }
}
