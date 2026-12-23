'use client'

import * as React from 'react'
import type { ApiResult } from '@/lib/api/client'

export interface SavedDraft {
  id: string
  /** The version that was saved. Left out when the route does not tell. */
  updatedAt?: string
}

export interface DraftRoutes<Body> {
  create: (body: Body) => Promise<ApiResult<SavedDraft>>
  update: (id: string, body: Body) => Promise<ApiResult<SavedDraft>>
}

/**
 * Saves a form as a draft before it is sent. A second try after a failed send changes the draft
 * that is already there, so nothing is created twice.
 */
export function useSavedDraft<Body extends object>(
  { create, update }: DraftRoutes<Body>,
  /** What the form holds before anything was typed. */
  emptyBody: Body
) {
  const [draft, setDraft] = React.useState<SavedDraft | null>(null)
  const [content, setContent] = React.useState(() => JSON.stringify(emptyBody))

  const isUnsaved = (body: Body) => JSON.stringify(body) !== content

  const save = async (body: Body): Promise<ApiResult<SavedDraft>> => {
    if (draft && !isUnsaved(body)) return { ok: true, data: draft, status: 200 }
    const result = draft ? await update(draft.id, body) : await create(body)
    if (result.ok) {
      setDraft(result.data)
      setContent(JSON.stringify(body))
    }
    return result
  }

  /** Someone else changed the draft: save the form again before it is sent. */
  const saveAgain = () => setContent('')

  return { draft, isUnsaved, save, saveAgain }
}
