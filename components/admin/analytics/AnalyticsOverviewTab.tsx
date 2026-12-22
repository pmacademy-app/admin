'use client'

import React from 'react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { comparedWithBefore, type TabContext } from '@/components/admin/analytics/tab-data'
import { AdminFunnelChart } from '@/components/admin/dashboard/AdminFunnelChart'
import { KeyNumberTiles, StartedLearnersTile } from '@/components/admin/dashboard/KeyNumberTiles'
import {
  AdminLearnerActivityChartLazy as AdminLearnerActivityChart,
  AdminLearningActivityChartLazy as AdminLearningActivityChart,
} from '@/components/admin/ui/charts-lazy'
import { pluralize } from '@/lib/admin/format'
import type { AdminExecutiveOverview } from '@/lib/admin/types'

const counted = (count: number, one: string, many?: string) => (count === 0 ? 'Nobody' : pluralize(count, one, many))
/** "Nobody" says it all: "100% fewer" adds nothing. */
const growth = (count: number, change: number | null) => (count === 0 ? '' : comparedWithBefore(change))

export function AnalyticsOverviewTab({ data, range, read }: { data: AdminExecutiveOverview } & TabContext) {
  const { kpis, funnel, consolidatedSeries } = data
  const { trends } = kpis

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="Is Prodily growing?"
        answer={
          read(kpis.newUsers) === null || read(kpis.activeLearners) === null
            ? null
            : `${counted(kpis.newUsers, 'person', 'people')} signed up ${range.during}${growth(kpis.newUsers, trends.newUsers)}. ` +
              `${counted(kpis.activeLearners, 'learner')} earned XP${growth(kpis.activeLearners, trends.activeLearners)}.`
        }
        note={range.comparison}
      />
      <KeyNumberTiles
        kpis={kpis}
        window={range.window}
        read={read}
        started={<StartedLearnersTile value={read(kpis.startedLearners)} change={trends.startedLearners} />}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <AdminLearnerActivityChart data={consolidatedSeries} />
        <AdminLearningActivityChart data={consolidatedSeries} />
      </div>
      {/* The service leaves the steps out only when they could not be read. */}
      <AdminFunnelChart stages={funnel} failed={funnel.length === 0} />
    </div>
  )
}
