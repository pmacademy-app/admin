import React from 'react'
import type { Column } from '@/components/admin/ui/AdminDataTable'
import {
  AdminErrorSeverityBadge,
  AdminErrorStatusBadge,
  AdminIgnoredBadge,
  AdminRegressionBadge,
} from '@/components/admin/system/AdminErrorBadges'
import { appLabel, areaLabel } from '@/components/admin/system/error-labels'
import type { AdminErrorGroup } from '@/lib/admin/types'
import { formatDate, formatDateTime, formatNumber } from '@/lib/admin/format'

/** What went wrong and what to do about it. The operation name is there to search the code for. */
export function ErrorGroupMessage({ group }: { group: AdminErrorGroup }) {
  return (
    <div className="min-w-0 space-y-1 md:min-w-72 md:max-w-xl">
      <p className="line-clamp-2 text-sm font-medium leading-snug text-admin-fg [overflow-wrap:anywhere]">
        {group.message}
      </p>
      {group.nextAction && (
        <p className="line-clamp-2 text-xs font-normal leading-relaxed text-admin-fg-muted">
          <span className="font-medium text-admin-fg">Next: </span>
          {group.nextAction}
        </p>
      )}
      <p className="font-mono text-xs font-normal text-admin-fg-subtle [overflow-wrap:anywhere]">{group.operation}</p>
      {(group.regression || group.ignored) && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {group.regression && <AdminRegressionBadge />}
          {group.ignored && <AdminIgnoredBadge />}
        </div>
      )}
    </div>
  )
}

/** The columns Alerts and Errors share. Each list adds its own first column. */
export const ERROR_GROUP_COLUMNS: Column<AdminErrorGroup>[] = [
  { header: 'Severity', cell: (group) => <AdminErrorSeverityBadge severity={group.severity} /> },
  {
    header: 'Where',
    className: 'whitespace-nowrap',
    cell: (group) => (
      <>
        <p className="text-admin-fg">{areaLabel(group.category)}</p>
        {group.app && <p className="font-normal text-admin-fg-subtle">{appLabel(group.app)}</p>}
      </>
    ),
  },
  {
    header: 'Times seen',
    className: 'tabular-nums md:text-right',
    headerClassName: 'whitespace-nowrap text-right',
    cell: (group) => formatNumber(group.occurrences),
  },
  {
    header: 'Last seen',
    className: 'whitespace-nowrap tabular-nums',
    cell: (group) => (
      <>
        <p>{formatDateTime(group.lastSeen)}</p>
        <p className="font-normal text-admin-fg-subtle">First on {formatDate(group.firstSeen)}</p>
      </>
    ),
  },
  { header: 'Status', cell: (group) => <AdminErrorStatusBadge status={group.status} /> },
]
