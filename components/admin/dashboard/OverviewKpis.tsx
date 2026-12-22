import React, { Suspense } from 'react'
import { Users, UserCheck, UserPlus, ShieldCheck, BookOpen, GraduationCap, Zap, Award } from 'lucide-react'
import { loadDashboardKpis, loadDashboardVerifiedUsers } from '@/lib/admin/dashboard-service'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { OverviewKpiCardSkeleton } from '@/components/admin/dashboard/OverviewSkeletons'
import type { OverviewRangeProps } from '@/components/admin/dashboard/types'
import { formatNumber } from '@/lib/admin/format'

function trend(value: number | null, positiveIsGood = true) {
  if (value === null || value === 0) return undefined
  const isPositive = value > 0
  const good = positiveIsGood ? isPositive : !isPositive
  return { value: `${isPositive ? '+' : ''}${value}%`, positive: good }
}

/**
 * The Verified Users card. It reads the Auth admin API, the slowest call on the page, so it
 * streams in behind its own Suspense boundary instead of holding back the other seven cards.
 */
export async function OverviewVerifiedUsersKpi({
  rangeKey,
  from,
  to,
  slice,
}: OverviewRangeProps & {
  /** The load already started by OverviewKpis, so it runs alongside the other KPIs. */
  slice?: ReturnType<typeof loadDashboardVerifiedUsers>
}) {
  const { verifiedUsers, verifiedUsersTrend, failed } = await (slice ?? loadDashboardVerifiedUsers(rangeKey, from, to))

  return (
    <AdminKpiCard
      title="Verified Users"
      value={failed ? 'Unavailable' : formatNumber(verifiedUsers)}
      subtitle={failed ? 'Could not reach the Auth API' : 'All-time verified accounts'}
      icon={ShieldCheck}
      iconColor={failed ? 'text-admin-warning' : 'text-admin-success'}
      trend={failed ? undefined : trend(verifiedUsersTrend)}
    />
  )
}

/** The 8-card KPI grid for the selected range. */
export async function OverviewKpis({ rangeKey, from, to }: OverviewRangeProps) {
  // Started before the await below, not when the card renders: the Auth call is the slowest on
  // the page, and waiting for the other KPIs first would add their time to it.
  const verifiedSlice = loadDashboardVerifiedUsers(rangeKey, from, to)
  // Nothing awaits it until the card renders; mark a rejection handled so it is not reported as
  // unhandled meanwhile. The card's own await still sees it.
  verifiedSlice.catch(() => {})
  const { kpis, failed } = await loadDashboardKpis(rangeKey, from, to)

  return (
    <div className="space-y-3">
      {failed && <AdminLoadWarning message="Key metrics could not be loaded. Showing zeros until they do." />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <AdminKpiCard
          title="Total Users"
          value={formatNumber(kpis.totalUsers)}
          subtitle="All-time registered accounts"
          icon={Users}
          trend={trend(kpis.trends.totalUsers)}
        />
        <AdminKpiCard
          title="Active Learners"
          value={formatNumber(kpis.activeLearners)}
          subtitle="Earned XP in selected range"
          icon={UserCheck}
          iconColor="text-admin-success"
          trend={trend(kpis.trends.activeLearners)}
        />
        <AdminKpiCard
          title="New Users"
          value={formatNumber(kpis.newUsers)}
          subtitle="Registered in selected range"
          icon={UserPlus}
          iconColor="text-admin-info"
          trend={trend(kpis.trends.newUsers)}
        />
        <Suspense fallback={<OverviewKpiCardSkeleton label="verified users" />}>
          <OverviewVerifiedUsersKpi rangeKey={rangeKey} from={from} to={to} slice={verifiedSlice} />
        </Suspense>
        <AdminKpiCard
          title="Lessons Completed"
          value={formatNumber(kpis.lessonsCompleted)}
          subtitle="Completed lessons in range"
          icon={BookOpen}
          iconColor="text-admin-accent"
          trend={trend(kpis.trends.lessonsCompleted)}
        />
        <AdminKpiCard
          title="Course Completion"
          value={`${kpis.courseCompletionPct}%`}
          subtitle="Learners who finished the curriculum"
          icon={GraduationCap}
          iconColor="text-admin-warning"
          trend={trend(kpis.trends.courseCompletionPct)}
        />
        <AdminKpiCard
          title="XP Earned"
          value={formatNumber(kpis.xpEarned)}
          subtitle="Total XP awarded in range"
          icon={Zap}
          iconColor="text-admin-info"
          trend={trend(kpis.trends.xpEarned)}
        />
        <AdminKpiCard
          title="Certificates Issued"
          value={formatNumber(kpis.certificatesIssued)}
          subtitle="Certificates in range"
          icon={Award}
          iconColor="text-admin-success"
          trend={trend(kpis.trends.certificatesIssued)}
        />
      </div>
    </div>
  )
}
