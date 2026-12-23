'use client'

import React from 'react'
import { Users } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { CHART_ACCENT, CHART_SECOND, TimeSeriesChart } from '@/components/admin/dashboard/TimeSeriesChart'
import type { AdminTimeSeriesPoint } from '@/lib/admin/types'

const SERIES = [
  { key: 'activeLearners', label: 'Active learners', color: CHART_ACCENT },
  { key: 'newUsers', label: 'New sign-ups', color: CHART_SECOND },
]

/** A part of the active learners, so its line would sit on top of theirs. Listed, not drawn. */
const DETAILS = [{ key: 'returningLearners', label: 'Active before this period too' }]

export function AdminLearnerActivityChart({ data }: { data: AdminTimeSeriesPoint[] }) {
  const hasData = data.some((day) => day.activeLearners > 0 || day.newUsers > 0)

  return (
    <AdminSection title="Learners per day" description="A learner is active on a day they earn XP." icon={Users}>
      {hasData ? (
        <TimeSeriesChart points={data} series={SERIES} details={DETAILS} kind="line" unit="People per day" />
      ) : (
        <AdminEmptyState
          icon={Users}
          title="Nobody was active in this period"
          description="Choose a longer period to see earlier activity."
          className="py-10"
        />
      )}
    </AdminSection>
  )
}
