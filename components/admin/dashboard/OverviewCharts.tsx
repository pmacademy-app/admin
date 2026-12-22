import React from 'react'
import { loadDashboardSeries } from '@/lib/admin/dashboard-service'
import { AdminLearnerActivityChartLazy, AdminLearningActivityChartLazy } from '@/components/admin/ui/charts-lazy'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import type { OverviewRangeProps } from '@/components/admin/dashboard/types'

/** The two activity charts. recharts loads on demand through charts-lazy. */
export async function OverviewCharts({ rangeKey, from, to }: OverviewRangeProps) {
  const { series, failed } = await loadDashboardSeries(rangeKey, from, to)
  if (failed) return <AdminErrorState title="The activity charts could not be loaded" description="The rest of the page is up to date." />

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <AdminLearnerActivityChartLazy data={series} />
      <AdminLearningActivityChartLazy data={series} />
    </div>
  )
}
