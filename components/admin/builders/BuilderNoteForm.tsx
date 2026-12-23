'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { readSaveResult, SaveResultAlert, type SaveResult } from '@/components/admin/builders/builder-save'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { formatNumber } from '@/lib/admin/format'
import { apiPost } from '@/lib/api/client'
import type { AdminBuilderContributionResponse } from '@/lib/api/contracts/admin'
import { CONTRIBUTION_LIMITS } from '@/lib/builders/contribution-schema'

/** Adds a note to the history that only admins can read. */
export function BuilderNoteForm({ contributionId }: { contributionId: string }) {
  const router = useRouter()
  const [note, setNote] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [result, setResult] = React.useState<SaveResult | null>(null)
  const body = note.trim()

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (body === '' || saving) return
    setSaving(true)
    setResult(null)
    const response = await apiPost<AdminBuilderContributionResponse>(
      `/api/admin/builders/contributions/${contributionId}/notes`,
      { body }
    )
    setSaving(false)
    setResult(readSaveResult(response, 'Note added'))
    if (!response.ok) return
    setNote('')
    router.refresh()
  }

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="space-y-3">
        <AdminField
          label="Add a note"
          hint={`Only admins can read it. ${formatNumber(body.length)} of ${formatNumber(CONTRIBUTION_LIMITS.noteMax)} characters.`}
        >
          <AdminTextarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={CONTRIBUTION_LIMITS.noteMax}
            rows={3}
          />
        </AdminField>
        <AdminButton type="submit" disabled={body === ''} busy={saving}>
          Add note
        </AdminButton>
      </form>
      {result && <SaveResultAlert result={result} onReload={() => router.refresh()} />}
    </div>
  )
}
