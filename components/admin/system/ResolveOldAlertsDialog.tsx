'use client'

import React from 'react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { ALERTS_URL, groupsNotSeenFor, readOpenGroups } from '@/components/admin/system/alert-groups'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import type { AdminErrorGroup } from '@/lib/admin/types'
import type { AdminErrorStatusChangeResponse } from '@/lib/api/contracts/admin'
import { formatNumber, pluralize } from '@/lib/admin/format'
import { apiPatch } from '@/lib/api/client'

const DAY_CHOICES = [7, 14, 30, 60, 90]

type OpenGroups = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; groups: AdminErrorGroup[]; at: number }

/** Counts what would be resolved while the dialog is open, so the number is never a guess. */
function useOpenGroups(open: boolean) {
  const [read, setRead] = React.useState<OpenGroups>({ state: 'loading' })
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    if (!open) return
    let current = true
    readOpenGroups().then(
      (groups) => current && setRead({ state: 'ready', groups, at: Date.now() }),
      () => current && setRead({ state: 'failed' })
    )
    return () => {
      current = false
      setRead({ state: 'loading' })
    }
  }, [open, attempt])

  return { read, retry: () => setAttempt((n) => n + 1) }
}

/** Closes the backlog in one go: every open alert that has not come back for a while. */
export function ResolveOldAlertsDialog({
  open,
  onOpenChange,
  onResolved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onResolved: () => void
}) {
  const { toast } = useAdminToast()
  const [days, setDays] = React.useState(30)
  const { read, retry } = useOpenGroups(open)
  const countFor = (choice: number) =>
    read.state === 'ready' ? groupsNotSeenFor(read.groups, choice, read.at).length : null
  const count = countFor(days)

  const resolve = async () => {
    const result = await apiPatch<AdminErrorStatusChangeResponse>(ALERTS_URL, { olderThanDays: days, status: 'resolved' })
    if (!result.ok) return result
    toast(`${pluralize(result.data.changedGroups, 'old alert')} resolved.`, 'success')
    onResolved()
  }

  return (
    <AdminConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Resolve old alerts"
      description="Resolves every open alert that has not been seen for a while, including warnings and ignored ones. The filters on the page do not matter here. An alert opens again if the error comes back."
      confirmLabel={count ? `Resolve ${pluralize(count, 'alert')}` : 'Resolve'}
      confirmDisabled={!count}
      onConfirm={resolve}
    >
      <AdminField
        label="Not seen for"
        hint={
          read.state === 'loading'
            ? 'Counting alerts…'
            : count === 0
              ? 'No open alert is that old.'
              : count !== null && read.state === 'ready'
                ? `${pluralize(count, 'alert')} of ${formatNumber(read.groups.length)} open will be resolved.`
                : undefined
        }
      >
        <AdminSelect value={days} onChange={(event) => setDays(Number(event.target.value))}>
          {DAY_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {choice} days{countFor(choice) === null ? '' : ` (${pluralize(countFor(choice) ?? 0, 'alert')})`}
            </option>
          ))}
        </AdminSelect>
      </AdminField>
      {read.state === 'failed' && (
        <AdminLoadWarning
          message="The open alerts could not be counted, so nothing can be resolved yet."
          onRetry={retry}
        />
      )}
    </AdminConfirmDialog>
  )
}
