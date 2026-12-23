import React, { Suspense } from 'react'
import { loadDashboardKpis, loadDashboardStartedLearners } from '@/lib/admin/dashboard-service'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { KeyNumberTiles, StartedLearnersTile } from '@/components/admin/dashboard/KeyNumberTiles'
import { OverviewKpiCardSkeleton } from '@/components/admin/dashboard/OverviewSkeletons'
import { describeRange } from '@/components/admin/dashboard/range-text'
import type { OverviewRangeProps } from '@/components/admin/dashboard/types'

/** The started learners card. It fails on its own, so it streams in behind its own boundary. */
export async function OverviewStartedLearnersKpi({
  rangeKey,
  from,
  to,
  slice,
}: OverviewRangeProps & {
  /** The load already started by OverviewKpis, so it runs alongside the other KPIs. */
  slice?: ReturnType<typeof loadDashboardStartedLearners>
}) {
  const { startedLearners, startedLearnersTrend, failed } = await (slice ?? loadDashboardStartedLearners(rangeKey, from, to))

  return (
    <StartedLearnersTile
      value={startedLearners}
      change={startedLearnersTrend}
      unavailable={failed && 'This number could not be loaded.'}
    />
  )
}

/** The 8-card KPI grid for the selected range. */
export async function OverviewKpis({ rangeKey, from, to }: OverviewRangeProps) {
  // Started before the await below, not when the card renders, so it runs alongside the others.
  const startedSlice = loadDashboardStartedLearners(rangeKey, from, to)
  // Nothing awaits it until the card renders; mark a rejection handled so it is not reported as
  // unhandled meanwhile. The card's own await still sees it.
  startedSlice.catch(() => {})
  const { range, kpis, failed } = await loadDashboardKpis(rangeKey, from, to)
  const { window, comparison } = describeRange(range)

  return (
    <section aria-labelledby="overview-kpis" className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 id="overview-kpis" className="text-sm font-semibold text-admin-fg">
          Key numbers
        </h2>
        <p className="text-xs text-admin-fg-muted">{comparison}</p>
      </div>
      {failed && <AdminLoadWarning message="Key metrics could not be loaded." />}
      <KeyNumberTiles
        kpis={kpis}
        window={window}
        // The loader answers a failure with zeros, which would read as real numbers.
        read={(value) => (failed ? null : value)}
        started={
          <Suspense fallback={<OverviewKpiCardSkeleton label="started learners" />}>
            <OverviewStartedLearnersKpi rangeKey={rangeKey} from={from} to={to} slice={startedSlice} />
          </Suspense>
        }
      />
    </section>
  )
}
