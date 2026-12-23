'use client'

import React from 'react'
import { AdminSystemStatusBadge } from '@/components/admin/system/AdminSystemStatusBadge'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminSystemRecentError, AdminSystemServiceDetail } from '@/lib/admin/types'
import { formatDateTime } from '@/lib/admin/format'

function RecentErrors({ errors, failed }: { errors: AdminSystemRecentError[]; failed?: boolean }) {
  if (failed) {
    return <AdminLoadWarning message="Recent errors could not be read. There may be some." />
  }
  if (errors.length === 0) {
    return <p className="text-xs text-admin-fg-muted">No errors on record for this service.</p>
  }
  return (
    <ul className="divide-y divide-admin-border rounded-lg border border-admin-border">
      {errors.map((error) => (
        <li key={error.id} className="space-y-1.5 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <AdminStatusBadge status={error.severity} tone={error.severity === 'warning' ? 'warning' : 'danger'} />
            <span className="tabular-nums text-admin-fg-muted">{formatDateTime(error.timestamp)}</span>
          </div>
          <p className="font-medium text-admin-fg [overflow-wrap:anywhere]">{error.message}</p>
          <p className="font-mono text-admin-fg-subtle [overflow-wrap:anywhere]">{error.operation}</p>
        </li>
      ))}
    </ul>
  )
}

/** One service: what was measured, and the newest errors that belong to it. */
export function AdminServiceDetailDrawer({
  detail,
  onClose,
}: {
  detail: AdminSystemServiceDetail | null
  onClose: () => void
}) {
  return (
    <AdminDrawer
      open={detail !== null}
      onOpenChange={(open) => !open && onClose()}
      title={detail?.label ?? 'Service'}
      description={detail?.summary}
    >
      {detail && (
        <>
          <AdminSystemStatusBadge status={detail.status} />

          {detail.metrics.length > 0 && (
            <div className="grid grid-cols-2 gap-3 text-sm font-semibold tabular-nums text-admin-fg">
              {detail.metrics.map(({ label, value }) => (
                <AdminDetailItem key={label} label={label} value={value} />
              ))}
            </div>
          )}

          {detail.note && <p className="text-xs leading-relaxed text-admin-fg-muted">{detail.note}</p>}

          {detail.recentErrors && (
            <section aria-labelledby="service-errors" className="space-y-2">
              <h3 id="service-errors" className="text-sm font-semibold text-admin-fg">
                Newest errors
              </h3>
              <RecentErrors errors={detail.recentErrors} failed={detail.recentErrorsFailed} />
            </section>
          )}
        </>
      )}
    </AdminDrawer>
  )
}
