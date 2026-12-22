'use client'

import React from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { AdminServiceDetailDrawer } from '@/components/admin/system/AdminServiceDetailDrawer'
import { AdminSystemStatusBadge } from '@/components/admin/system/AdminSystemStatusBadge'
import { ScheduledJobs } from '@/components/admin/system/ScheduledJobs'
import { SignInProblems } from '@/components/admin/system/SignInProblems'
import { SystemConnections } from '@/components/admin/system/SystemConnections'
import { useRefreshHealth } from '@/components/admin/system/use-refresh-health'
import { AdminAlert, type AdminAlertVariant } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import type {
  AdminAuthHealthTelemetry,
  AdminSystemHealthOverview,
  AdminSystemServiceDetail,
  AdminSystemServiceStatus,
} from '@/lib/admin/types'
import { formatDateTime, formatTime } from '@/lib/admin/format'

/** The same words as the status in the header, so the two never seem to disagree. */
const OVERALL: Record<AdminSystemHealthOverview['overallStatus'], { title: string; variant: AdminAlertVariant }> = {
  healthy: { title: 'All systems normal', variant: 'success' },
  degraded: { title: 'Needs a look', variant: 'warning' },
  down: { title: 'Database unreachable', variant: 'danger' },
  unknown: { title: 'Status unknown', variant: 'warning' },
}

const WORST_FIRST: ReadonlyArray<AdminSystemServiceStatus['status']> = ['down', 'degraded', 'unknown']

/** Why the overall status is what it is: the services behind it, worst first. */
function reason({ overallStatus, services }: AdminSystemHealthOverview): string {
  if (overallStatus === 'healthy') return 'Every service answered and the jobs are on time.'
  const behind = WORST_FIRST.flatMap((status) => services.filter((service) => service.status === status))
  if (behind.length === 0) return 'The checks could not be read. Refresh in a minute.'
  return `${behind.map((service) => `${service.label}: ${service.summary}`).join('. ')}.`
}

function ServiceCard({ service, onOpen }: { service: AdminSystemServiceStatus; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex cursor-pointer flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-4 text-left shadow-card transition-colors hover:border-admin-border-strong sm:p-5"
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="text-sm font-semibold text-admin-fg">{service.label}</span>
        <AdminSystemStatusBadge status={service.status} />
      </span>
      <span className="text-sm text-admin-fg [overflow-wrap:anywhere]">{service.summary}</span>
      <span className="mt-auto flex w-full items-center justify-between gap-2 text-xs text-admin-fg-muted">
        <span>
          {service.detail}
          {service.lastChecked && `, checked ${formatTime(service.lastChecked)}`}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
      </span>
    </button>
  )
}

/** Health tab: is anything wrong, which service, and when the scheduled jobs last ran. */
export function AdminSystemHealthWorkspace({
  overview,
  serviceDetails,
  authHealth,
}: {
  overview: AdminSystemHealthOverview
  serviceDetails: Record<string, AdminSystemServiceDetail>
  authHealth: AdminAuthHealthTelemetry
}) {
  const { refresh, isRefreshing } = useRefreshHealth()
  const [opened, setOpened] = React.useState<string | null>(null)
  const { title, variant } = OVERALL[overview.overallStatus]
  const service = overview.services.find(({ id }) => id === opened)

  return (
    <div className="space-y-6">
      <AdminAlert
        variant={variant}
        title={
          <span role="heading" aria-level={2}>
            {title}
          </span>
        }
        description={
          <>
            <p>{reason(overview)}</p>
            <p className="tabular-nums">Checked {formatDateTime(overview.lastCheckedAt)}</p>
          </>
        }
        action={
          <AdminButton size="sm" icon={RefreshCw} busy={isRefreshing} onClick={() => void refresh()}>
            Check again
          </AdminButton>
        }
      />

      {overview.services.length > 0 && (
        <section aria-label="Services" className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {overview.services.map((service) => (
            <ServiceCard key={service.id} service={service} onOpen={() => setOpened(service.id)} />
          ))}
        </section>
      )}

      <ScheduledJobs jobs={overview.cronJobs} />
      <SignInProblems auth={authHealth} />
      <SystemConnections connections={overview.integrations} />

      <AdminServiceDetailDrawer
        detail={
          service
            ? (serviceDetails[service.id] ?? { ...service, metrics: [], recentErrors: [], recentErrorsFailed: true })
            : null
        }
        onClose={() => setOpened(null)}
      />
    </div>
  )
}
