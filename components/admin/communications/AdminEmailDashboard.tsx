'use client'

import * as React from 'react'
import { Mail } from 'lucide-react'
import { EmailLog, type EmailLogProps } from '@/components/admin/communications/EmailLog'
import { CHART_ACCENT, CHART_SECOND, TimeSeriesChart } from '@/components/admin/dashboard/TimeSeriesChart'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminEmailQueueMetrics, AdminEmailVolumePoint } from '@/lib/admin/communications-service'
import { pluralize } from '@/lib/admin/format'

/** `sent` counts every email put in the queue that day, so it is called Queued. */
const SERIES = [
  { key: 'sent', label: 'Queued', color: CHART_ACCENT },
  { key: 'delivered', label: 'Delivered', color: CHART_SECOND },
]
/** Too few to see as a line next to the others. Listed in the tooltip and the table. */
const DETAILS = [{ key: 'failed', label: 'Failed' }]

/** Share of the emails that reached a result in the last 24 hours. */
function deliveryRate({ delivered24h, failed24h }: AdminEmailQueueMetrics): string {
  const finished = delivered24h + failed24h
  return finished > 0 ? `${Math.round((delivered24h / finished) * 100)}%` : '-'
}

const waitingOf = ({ pending, retrying, processing }: AdminEmailQueueMetrics) => pending + retrying + processing

function describeWaiting(metrics: AdminEmailQueueMetrics | null): string {
  if (!metrics) return 'The number could not be read'
  if (metrics.overdue > 0) return `${metrics.overdue} overdue. See the Queue tab.`
  return waitingOf(metrics) > 0 ? 'Going out with the next run' : 'Nothing is waiting'
}

function VolumeChart({ volume }: { volume: AdminEmailVolumePoint[] }) {
  if (!volume.some((day) => day.sent > 0)) {
    return (
      <AdminEmptyState
        icon={Mail}
        title="No emails in the last 14 days"
        description="As soon as an email is queued, the days show up here."
        className="py-10"
      />
    )
  }
  const points = volume.map((day, index) => ({ ...day, inProgress: index === volume.length - 1 }))
  return <TimeSeriesChart points={points} series={SERIES} details={DETAILS} kind="line" unit="Emails per day" />
}

export interface AdminEmailDashboardProps extends Omit<EmailLogProps, 'canRetry'> {
  /** `null` when they could not be read. */
  metrics: AdminEmailQueueMetrics | null
  volume: AdminEmailVolumePoint[] | null
}

/** Is email going out? Numbers of the last day, two weeks as a chart, and every single email. */
export function AdminEmailDashboard({ metrics, volume, ...log }: AdminEmailDashboardProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard title="Delivered" value={metrics && metrics.delivered24h} subtitle="Last 24 hours" />
        <AdminKpiCard title="Failed" value={metrics && metrics.failed24h} subtitle="Last 24 hours" />
        <AdminKpiCard
          title="Delivery rate"
          value={metrics && deliveryRate(metrics)}
          subtitle="Delivered out of delivered and failed, last 24 hours"
        />
        <AdminKpiCard
          title="Waiting now"
          value={metrics && waitingOf(metrics)}
          subtitle={describeWaiting(metrics)}
        />
      </div>

      <AdminSection
        title="Last 14 days"
        description="Counted on the day an email was queued. Days start at 5:30 AM India time."
        icon={Mail}
      >
        {volume ? <VolumeChart volume={volume} /> : <AdminLoadWarning message="The emails per day could not be loaded." />}
      </AdminSection>

      <AdminSection
        title="All emails"
        description="To retry a failed email, open the Queue tab."
        meta={log.history ? pluralize(log.history.total, 'email') : undefined}
      >
        <EmailLog {...log} />
      </AdminSection>
    </div>
  )
}
