'use client'

import React from 'react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import type { ApiResult } from '@/lib/api/client'
import type { AdminBuilderContributionResponse } from '@/lib/api/contracts/admin'

export type SaveResult =
  | { status: 'saved'; title: string; audited: boolean }
  | { status: 'stale' }
  | { status: 'failed'; message: string }

/** What a save led to. A 409 means the contribution is no longer in the status shown here. */
export function readSaveResult(result: ApiResult<AdminBuilderContributionResponse>, title: string): SaveResult {
  if (result.ok) return { status: 'saved', title, audited: result.data.auditRecorded }
  if (result.error.status === 409) return { status: 'stale' }
  return { status: 'failed', message: result.error.message }
}

export function SaveResultAlert({ result, onReload }: { result: SaveResult; onReload: () => void }) {
  if (result.status === 'stale') {
    return (
      <AdminAlert
        announce
        variant="danger"
        title="Someone else changed this contribution"
        description="Your change was not saved. Reload to see the latest status, then try again."
        action={
          <AdminButton size="sm" onClick={onReload}>
            Reload
          </AdminButton>
        }
      />
    )
  }
  if (result.status === 'failed') {
    return <AdminAlert announce variant="danger" title="This was not saved" description={result.message} />
  }
  return (
    <AdminAlert
      announce
      variant={result.audited ? 'success' : 'warning'}
      title={result.title}
      description={result.audited ? undefined : 'It was saved, but the audit log could not record it.'}
    />
  )
}
