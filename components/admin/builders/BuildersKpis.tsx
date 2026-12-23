import React from 'react'
import { CheckCircle2, Inbox, Rocket, Search } from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { formatNumber } from '@/lib/admin/format'
import type { ContributionStatus } from '@/lib/builders/contribution-schema'

/** How many contributions wait, are being looked at, and are done. */
export function BuildersKpis({
  total,
  byStatus,
  failed,
}: {
  total: number
  byStatus: Record<ContributionStatus, number>
  failed: boolean
}) {
  const value = (count: number) => (failed ? null : formatNumber(count))
  const note = (count: number, words: string) => (failed ? undefined : `${formatNumber(count)} ${words}`)
  return (
    <>
      <AdminKpiCard
        title="New"
        value={value(byStatus.new)}
        subtitle={failed ? undefined : 'Waiting for a first look'}
        icon={Inbox}
        iconColor="text-admin-info"
      />
      <AdminKpiCard
        title="In review"
        value={value(byStatus.under_review + byStatus.needs_info)}
        subtitle={note(byStatus.needs_info, 'need more info')}
        icon={Search}
        iconColor="text-admin-warning"
      />
      <AdminKpiCard
        title="Accepted"
        value={value(byStatus.accepted)}
        subtitle={note(byStatus.shipped, 'shipped')}
        icon={CheckCircle2}
        iconColor="text-admin-success"
      />
      <AdminKpiCard title="Total" value={value(total)} subtitle={note(byStatus.closed, 'closed')} icon={Rocket} />
    </>
  )
}
