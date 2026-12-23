'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { readSaveResult, SaveResultAlert, type SaveResult } from '@/components/admin/builders/builder-save'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { builderStatusLabel } from '@/lib/admin/builders-display'
import { apiPatch } from '@/lib/api/client'
import type { AdminBuilderContributionResponse } from '@/lib/api/contracts/admin'
import {
  CONTRIBUTION_LIMITS,
  CONTRIBUTION_TRANSITIONS,
  transitionNeedsOutcome,
  transitionNeedsReason,
  type BuilderContributionRow,
  type ContributionStatus,
} from '@/lib/builders/contribution-schema'

/** Moves a contribution to one of the statuses the rules allow, with the reason some of them need. */
export function BuilderStatusForm({ contribution }: { contribution: BuilderContributionRow }) {
  const router = useRouter()
  const [toStatus, setToStatus] = React.useState<ContributionStatus | ''>('')
  const [reason, setReason] = React.useState('')
  const [outcome, setOutcome] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [result, setResult] = React.useState<SaveResult | null>(null)

  const nextStatuses = CONTRIBUTION_TRANSITIONS[contribution.status] ?? []
  const needsReason = toStatus !== '' && transitionNeedsReason(contribution.status, toStatus)
  const needsOutcome = toStatus !== '' && transitionNeedsOutcome(toStatus)
  const isComplete = toStatus !== '' && (!needsReason || reason.trim() !== '') && (!needsOutcome || outcome.trim() !== '')

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (toStatus === '' || !isComplete || saving) return
    setSaving(true)
    setResult(null)
    const response = await apiPatch<AdminBuilderContributionResponse>(
      `/api/admin/builders/contributions/${contribution.id}`,
      {
        expectedStatus: contribution.status,
        toStatus,
        ...(needsReason && { reason: reason.trim() }),
        ...(needsOutcome && { outcomeNote: outcome.trim() }),
      }
    )
    setSaving(false)
    setResult(readSaveResult(response, `Moved to ${builderStatusLabel(toStatus)}`))
    if (!response.ok) return
    setToStatus('')
    setReason('')
    setOutcome('')
    router.refresh()
  }

  return (
    <div className="space-y-3">
      {nextStatuses.length === 0 ? (
        <p className="text-sm text-admin-fg-muted">
          {builderStatusLabel(contribution.status)} is final. The status cannot change from here.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <AdminField label="Move to">
            <AdminSelect value={toStatus} onChange={(event) => setToStatus(event.target.value as ContributionStatus | '')}>
              <option value="">Choose a status</option>
              {nextStatuses.map((status) => (
                <option key={status} value={status}>
                  {builderStatusLabel(status)}
                </option>
              ))}
            </AdminSelect>
          </AdminField>
          {needsReason && (
            <AdminField label="Reason" required hint="Kept in the history. The contributor is not told automatically.">
              <AdminTextarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={CONTRIBUTION_LIMITS.reasonMax}
                rows={3}
              />
            </AdminField>
          )}
          {needsOutcome && (
            <AdminField label="What shipped" required hint="Kept in the history. The contributor is not told automatically.">
              <AdminTextarea
                value={outcome}
                onChange={(event) => setOutcome(event.target.value)}
                maxLength={CONTRIBUTION_LIMITS.reasonMax}
                rows={3}
              />
            </AdminField>
          )}
          <AdminButton type="submit" variant="primary" disabled={!isComplete} busy={saving}>
            Update status
          </AdminButton>
        </form>
      )}
      {result && <SaveResultAlert result={result} onReload={() => router.refresh()} />}
    </div>
  )
}
