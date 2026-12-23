'use client'

import React from 'react'
import { CheckCheck, Eye, EyeOff } from 'lucide-react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import {
  AdminErrorSeverityBadge,
  AdminErrorStatusBadge,
  AdminIgnoredBadge,
  AdminRegressionBadge,
} from '@/components/admin/system/AdminErrorBadges'
import { AdminIncidentDetails } from '@/components/admin/system/AdminIncidentDetails'
import { appLabel, areaLabel } from '@/components/admin/system/error-labels'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSkeleton } from '@/components/admin/ui/AdminSkeleton'
import type { AdminErrorGroup, AdminErrorIncident } from '@/lib/admin/types'
import { formatDateTime, formatNumber } from '@/lib/admin/format'
import { apiPatch, apiPost, type ApiResult } from '@/lib/api/client'
import { useApiQuery } from '@/lib/api/hooks'

type Action = 'acknowledged' | 'resolved' | 'ignored' | 'unignored'

const DONE: Record<Action, string> = {
  acknowledged: 'Error acknowledged.',
  resolved: 'Error resolved.',
  ignored: 'Error ignored. It is still recorded, but it will not raise an alert.',
  unignored: 'This error can raise alerts again.',
}

function save(group: AdminErrorGroup, action: Action): Promise<ApiResult<unknown>> {
  const { fingerprint } = group
  if (action === 'acknowledged' || action === 'resolved') {
    return apiPatch('/api/admin/system/errors', { fingerprint, newStatus: action })
  }
  return apiPost('/api/admin/system/errors/ignore', { fingerprint, ignored: action === 'ignored' })
}

/** The newest time this error was recorded, read when the drawer opens. */
function LatestOccurrence({ fingerprint }: { fingerprint: string }) {
  const { data, error, isLoading, mutate } = useApiQuery<{ incident: AdminErrorIncident | null }>(
    `/api/admin/system/errors/latest?fingerprint=${encodeURIComponent(fingerprint)}`,
    { revalidateOnFocus: false }
  )
  if (isLoading) return <AdminSkeleton className="h-24" />
  if (error) {
    return <AdminLoadWarning message="The latest occurrence could not be loaded." onRetry={() => void mutate()} />
  }
  if (!data?.incident) {
    return <p className="text-xs text-admin-fg-muted">The latest occurrence is no longer stored.</p>
  }
  return <AdminIncidentDetails details={data.incident.details} userId={data.incident.userId} />
}

/** Everything known about one error, and what can be done with it. Opens while `group` is set. */
export function AdminErrorDetailDrawer({
  group,
  onClose,
  onChanged,
}: {
  group: AdminErrorGroup | null
  onClose: () => void
  /** The status or the ignore list changed on the server. */
  onChanged: () => void
}) {
  const { toast } = useAdminToast()
  const [saving, setSaving] = React.useState<Action | null>(null)
  const [failure, setFailure] = React.useState<string | null>(null)

  const [shownFor, setShownFor] = React.useState(group)
  if (group !== shownFor) {
    setShownFor(group)
    setFailure(null)
  }

  const run = async (action: Action) => {
    if (!group || saving) return
    setSaving(action)
    setFailure(null)
    const result = await save(group, action)
    setSaving(null)
    if (!result.ok) {
      setFailure(result.error.message)
      return
    }
    toast(DONE[action], 'success')
    onChanged()
    onClose()
  }

  return (
    <AdminDrawer
      open={group !== null}
      onOpenChange={(open) => !open && onClose()}
      title="Error details"
      description={group && `${areaLabel(group.category)}${group.app ? `, ${appLabel(group.app).toLowerCase()}` : ''}`}
      busy={saving !== null}
      footer={
        group && (
          <>
            <AdminButton
              variant="ghost"
              className="sm:mr-auto"
              icon={group.ignored ? Eye : EyeOff}
              busy={saving === 'ignored' || saving === 'unignored'}
              onClick={() => void run(group.ignored ? 'unignored' : 'ignored')}
            >
              {group.ignored ? 'Stop ignoring' : 'Ignore'}
            </AdminButton>
            {group.status === 'new' && (
              <AdminButton busy={saving === 'acknowledged'} onClick={() => void run('acknowledged')}>
                Acknowledge
              </AdminButton>
            )}
            {group.status !== 'resolved' && (
              <AdminButton
                variant="primary"
                icon={CheckCheck}
                busy={saving === 'resolved'}
                onClick={() => void run('resolved')}
              >
                Resolve
              </AdminButton>
            )}
          </>
        )
      }
    >
      {group && (
        <>
          {failure && <AdminAlert variant="danger" announce title={failure} />}

          <div className="space-y-3">
            <p className="text-sm font-medium leading-relaxed text-admin-fg [overflow-wrap:anywhere]">{group.message}</p>
            <div className="flex flex-wrap gap-2">
              <AdminErrorSeverityBadge severity={group.severity} />
              <AdminErrorStatusBadge status={group.status} />
              {group.regression && <AdminRegressionBadge />}
              {group.ignored && <AdminIgnoredBadge />}
            </div>
          </div>

          {group.nextAction && <AdminAlert variant="tip" title="What to do next" description={group.nextAction} />}

          <div className="grid grid-cols-2 gap-3 text-xs tabular-nums text-admin-fg">
            <AdminDetailItem label="First seen" value={formatDateTime(group.firstSeen)} />
            <AdminDetailItem label="Last seen" value={formatDateTime(group.lastSeen)} />
            <AdminDetailItem label="Times seen" value={formatNumber(group.occurrences)} />
            <AdminDetailItem label="Operation" value={<span className="font-mono">{group.operation}</span>} />
          </div>

          <section aria-labelledby="latest-occurrence" className="space-y-2">
            <h3 id="latest-occurrence" className="text-sm font-semibold text-admin-fg">
              Latest occurrence
            </h3>
            <LatestOccurrence key={group.fingerprint} fingerprint={group.fingerprint} />
          </section>

          <p className="text-xs leading-relaxed text-admin-fg-muted">
            An ignored error is still recorded, but it leaves these lists and never raises an alert.
          </p>
          <p className="font-mono text-xs text-admin-fg-subtle [overflow-wrap:anywhere]">
            <span className="font-sans">Group ID </span>
            {group.fingerprint}
          </p>
        </>
      )}
    </AdminDrawer>
  )
}
