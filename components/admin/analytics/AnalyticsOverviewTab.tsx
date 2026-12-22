'use client'

import React from 'react'
import {
  Users,
  Activity,
  BookOpen,
  GraduationCap,
  Zap,
  Award,
  TrendingUp,
  UserCheck,
} from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import {
  AdminLearnerActivityChartLazy as AdminLearnerActivityChart,
  AdminLearningActivityChartLazy as AdminLearningActivityChart,
} from '@/components/admin/ui/charts-lazy'
import { AdminFunnelChart } from '@/components/admin/dashboard/AdminFunnelChart'
import type { AdminExecutiveOverview } from '@/lib/admin/types'
import { formatNumber } from '@/lib/admin/format'

interface AnalyticsOverviewTabProps {
  data: AdminExecutiveOverview
}

function formatTrend(val: number | null | undefined) {
  if (val === null || val === undefined) return undefined
  const positive = val >= 0
  const prefix = positive ? '+' : ''
  return {
    value: `${prefix}${val.toFixed(1)}%`,
    positive,
  }
}

export function AnalyticsOverviewTab({ data }: AnalyticsOverviewTabProps) {
  const { kpis, funnel, consolidatedSeries } = data

  return (
    <div className="space-y-6">
      {/* Primary KPI Grid with period trends */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <AdminKpiCard
          title="Total Users"
          value={formatNumber(kpis.totalUsers)}
          subtitle="All registered learners"
          trend={formatTrend(kpis.trends.totalUsers)}
          icon={Users}
          iconColor="text-admin-accent"
        />
        <AdminKpiCard
          title="Active Learners"
          value={formatNumber(kpis.activeLearners)}
          subtitle="Active in selected range"
          trend={formatTrend(kpis.trends.activeLearners)}
          icon={Activity}
          iconColor="text-admin-info"
        />
        <AdminKpiCard
          title="New Users"
          value={formatNumber(kpis.newUsers)}
          subtitle="Joined in selected range"
          trend={formatTrend(kpis.trends.newUsers)}
          icon={UserCheck}
          iconColor="text-admin-success"
        />
        <AdminKpiCard
          title="Lessons Completed"
          value={formatNumber(kpis.lessonsCompleted)}
          subtitle="Completed in selected range"
          trend={formatTrend(kpis.trends.lessonsCompleted)}
          icon={BookOpen}
          iconColor="text-admin-warning"
        />
      </div>

      {/* Secondary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <AdminKpiCard
          title="Course Completion"
          value={`${kpis.courseCompletionPct.toFixed(1)}%`}
          subtitle="All registered learners"
          icon={GraduationCap}
          iconColor="text-admin-accent"
        />
        <AdminKpiCard
          title="XP Earned"
          value={formatNumber(kpis.xpEarned)}
          subtitle="Awarded in selected range"
          trend={formatTrend(kpis.trends.xpEarned)}
          icon={Zap}
          iconColor="text-admin-warning"
        />
        <AdminKpiCard
          title="Certificates Issued"
          value={formatNumber(kpis.certificatesIssued)}
          subtitle="Issued in selected range"
          trend={formatTrend(kpis.trends.certificatesIssued)}
          icon={Award}
          iconColor="text-admin-success"
        />
        <AdminKpiCard
          title="Verified Users"
          value={formatNumber(kpis.verifiedUsers)}
          subtitle={`${kpis.totalUsers > 0 ? Math.round((kpis.verifiedUsers / kpis.totalUsers) * 100) : 0}% verification rate`}
          icon={TrendingUp}
          iconColor="text-admin-info"
        />
      </div>

      {/* Funnel & Conversion Journey */}
      <AdminFunnelChart stages={funnel} />

      {/* Time-Series Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <AdminLearnerActivityChart data={consolidatedSeries} />
        <AdminLearningActivityChart data={consolidatedSeries} />
      </div>
    </div>
  )
}
