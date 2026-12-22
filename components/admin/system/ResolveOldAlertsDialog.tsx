'use client'

import React from 'react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { ALERTS_URL } from '@/components/admin/system/alert-groups'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import type { AdminOldAlertCount } from '@/lib/admin/types'
import type { AdminErrorStatusChangeResponse, AdminSystemAlertsResponse } from '@/lib/api/contracts/admin'
import { pluralize } from '@/lib/admin/format'
import { apiPatch } from '@/lib/api/client'
import { apiFetcher } from '@/lib/api/hooks'

const DAY_CHOICES = [7, 14, 30, 60, 90]
const COUNTS_URL = `${ALERTS_URL}?countOlderThanDays=${DAY_CHOICES.join()}&pageSize=1`

type OldCounts = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; counts: AdminOldAlertCount[] }

/** Counts what would be resolved each time the dialog opens, so the number is never a guess. */
function useOldAlertCounts(open: boolean) {
  const [read, setRead] = React.useState<OldCounts>({ state: 'loading' })
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    if (!open) return
    let current = true
    apiFetcher<AdminSystemAlertsResponse>(COUNTS_URL).then(
      ({ olderThan }) => current && setRead(olderThan ? { state: 'ready', counts: olderThan } : { state: 'failed' }),
      () => current && setRead({ state: 'failed' })
    )
    return () => {
      current = false
      setRead({ state: 'loading' })
    }
  }, [open, attempt])

  return { read, retry: () => setAttempt((n) => n + 1) }
}

function whatHappens({ groups, ignored }: AdminOldAlertCount): string {
  if (groups === 0) return 'No open alert is that old.'
  const including = ignored > 0 ? `, including ${pluralize(ignored, 'ignored alert')}` : ''
  return `${pluralize(groups, 'alert')} will be resolved${including}.`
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
  const { read, retry } = useOldAlertCounts(open)
  const countFor = (choice: number) =>
    read.state === 'ready' ? read.counts.find((count) => count.days === choice) : undefined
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
      confirmLabel={count?.groups ? `Resolve ${pluralize(count.groups, 'alert')}` : 'Resolve'}
      confirmDisabled={!count?.groups}
      onConfirm={resolve}
    >
      <AdminField label="Not seen for" hint={read.state === 'loading' ? 'Counting alerts…' : count && whatHappens(count)}>
        <AdminSelect value={days} onChange={(event) => setDays(Number(event.target.value))}>
          {DAY_CHOICES.map((choice) => {
            const old = countFor(choice)
            return (
              <option key={choice} value={choice}>
                {choice} days{old && ` (${pluralize(old.groups, 'alert')})`}
              </option>
            )
          })}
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
