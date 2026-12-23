'use client'

import * as React from 'react'
import { RotateCcw } from 'lucide-react'
import { EmailLog, retryTone, type EmailLogProps, type RetryAnswer } from '@/components/admin/communications/EmailLog'
import { ProcessEmailQueueButton } from '@/components/admin/communications/ProcessEmailQueueButton'
import { BULK_PACE } from '@/components/admin/communications/send-pace'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { apiPost } from '@/lib/api/client'
import type { AdminEmailQueueMetrics } from '@/lib/admin/communications-service'
import { formatDateTime, formatNumber, pluralize } from '@/lib/admin/format'

const RETRY_ALL_ROUTE = '/api/admin/emails/queue/retry-all'

const waitingOf = ({ pending, retrying, processing }: AdminEmailQueueMetrics) => pending + retrying + processing

function describeWaiting(metrics: AdminEmailQueueMetrics | null): string {
  if (!metrics) return 'The number could not be read'
  if (metrics.oldestPendingCreatedAt) return `Oldest since ${formatDateTime(metrics.oldestPendingCreatedAt)}`
  return waitingOf(metrics) > 0 ? 'Going out right now' : 'Nothing is waiting'
}

function QueueNumbers({ metrics }: { metrics: AdminEmailQueueMetrics | null }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <AdminKpiCard
        title="Waiting now"
        value={metrics && waitingOf(metrics)}
        subtitle={describeWaiting(metrics)}
      />
      <AdminKpiCard
        title="Overdue now"
        value={metrics && metrics.overdue}
        subtitle="Should have gone out 30 minutes ago or more"
      />
      <AdminKpiCard
        title="Delivered"
        value={metrics && metrics.delivered24h}
        subtitle="Last 24 hours"
      />
      <AdminKpiCard
        title="Failed"
        value={metrics && metrics.failed24h}
        subtitle="Last 24 hours"
      />
    </div>
  )
}

/** All-time numbers, apart from the ones above so nobody reads them as today's. */
function describeAllTime({ total, delivered, failed, deadLetter, suppressed, skipped }: AdminEmailQueueMetrics['allTime']) {
  const parts = [
    `${formatNumber(total)} emails`,
    `${formatNumber(delivered)} delivered`,
    `${formatNumber(failed + deadLetter)} failed`,
    `${formatNumber(suppressed + skipped)} left out`,
  ]
  return `All time: ${parts.join(', ')}.`
}

export interface AdminQueueViewProps extends Omit<EmailLogProps, 'canRetry'> {
  /** `null` when the numbers could not be read. */
  metrics: AdminEmailQueueMetrics | null
}

/** The working view of the queue: what waits, what failed, and how to get it moving. */
export function AdminQueueView({ metrics, ...log }: AdminQueueViewProps) {
  const { toast } = useAdminToast()
  const { refresh } = useUrlParams()
  const [isAsking, setIsAsking] = React.useState(false)

  const retryAll = async () => {
    const result = await apiPost<RetryAnswer>(RETRY_ALL_ROUTE, { statusFilter: 'all' })
    if (result.ok) {
      toast(result.data.message, retryTone(result.data))
      refresh()
    }
    return result
  }

  const failedEver = metrics && metrics.allTime.failed + metrics.allTime.deadLetter

  return (
    <div className="space-y-6">
      <QueueNumbers metrics={metrics} />
      <AdminSection
        title="Email queue"
        description="The learner site sends these every 5 minutes. The button asks it to start right away."
        meta={log.history ? pluralize(log.history.total, 'email') : undefined}
        actions={
          <>
            {failedEver !== 0 && (
              <AdminButton size="sm" icon={RotateCcw} onClick={() => setIsAsking(true)}>
                Retry all failed
              </AdminButton>
            )}
            <ProcessEmailQueueButton />
          </>
        }
      >
        <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">
          Broadcasts, reminders and recaps go out slowly, {BULK_PACE}, so a long list is normal.
          {metrics && ` ${describeAllTime(metrics.allTime)}`}
        </p>
        <EmailLog {...log} canRetry />
      </AdminSection>

      <AdminConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title="Retry all failed emails?"
        description="Every email that failed in the last 7 days goes back into the queue, up to 200 at a time. The learner site sends them with its next runs. Blocked addresses, people who turned these emails off, expired sign-in links and cancelled broadcasts are left out. Older failures stay as they are."
        confirmLabel="Retry failed emails"
        onConfirm={retryAll}
      />
    </div>
  )
}
