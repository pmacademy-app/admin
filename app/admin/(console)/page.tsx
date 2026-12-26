import React, { Suspense } from 'react'
import { LayoutDashboard } from 'lucide-react'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminDashboardRefreshButton } from '@/components/admin/ui/AdminDashboardRefreshButton'
import { AdminRangeSelector } from '@/components/admin/ui/AdminRangeSelector'
import { OverviewAttention } from '@/components/admin/dashboard/OverviewAttention'
import { OverviewKpis } from '@/components/admin/dashboard/OverviewKpis'
import { OverviewCharts } from '@/components/admin/dashboard/OverviewCharts'
import { OverviewFunnel } from '@/components/admin/dashboard/OverviewFunnel'
import { OverviewRecentActivity } from '@/components/admin/dashboard/OverviewRecentActivity'
import { OverviewSystemSnapshot } from '@/components/admin/dashboard/OverviewSystemSnapshot'
import { OverviewNorthStarTile, OverviewNorthStarTileSkeleton } from '@/components/admin/dashboard/OverviewNorthStarTile'
import {
  OverviewAttentionSkeleton,
  OverviewChartsSkeleton,
  OverviewFunnelSkeleton,
  OverviewKpisSkeleton,
  OverviewRecentActivitySkeleton,
  OverviewSystemSnapshotSkeleton,
} from '@/components/admin/dashboard/OverviewSkeletons'
import type { AdminDateRangeKey } from '@/lib/admin/types'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin')

interface AdminDashboardPageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

/**
 * Admin overview. The header and range selector render at once; every data block loads
 * through its own cached loader behind its own Suspense boundary, so a slow or failing
 * section never holds up (or blanks) the rest of the page.
 */
export default async function AdminDashboardPage({ searchParams }: AdminDashboardPageProps) {
  const params = await searchParams
  // 'all' belongs to three Analytics tabs; here it would load 30 days under the wrong name.
  const asked = typeof params.range === 'string' && params.range !== 'all' ? params.range : ''
  const rangeKey = (asked || '30d') as AdminDateRangeKey
  const from = typeof params.from === 'string' ? params.from : null
  const to = typeof params.to === 'string' ? params.to : null
  const range = { rangeKey, from, to }
  // Range-scoped blocks remount on a range change, so their skeleton shows while the new range loads.
  const rangeKeyId = `${rangeKey}|${from ?? ''}|${to ?? ''}`

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Dashboard"
        description="What is waiting for you, then how learning is going."
        icon={LayoutDashboard}
        actions={
          <>
            <Suspense fallback={<div className="h-9 w-72 rounded-lg border border-admin-border bg-admin-surface" />}>
              <AdminRangeSelector />
            </Suspense>
            <AdminDashboardRefreshButton />
          </>
        }
      />

      <Suspense fallback={<OverviewAttentionSkeleton />}>
        <OverviewAttention />
      </Suspense>

      {/* Not range-scoped: always this week against last week. */}
      <Suspense fallback={<OverviewNorthStarTileSkeleton />}>
        <OverviewNorthStarTile />
      </Suspense>

      <Suspense key={`kpis:${rangeKeyId}`} fallback={<OverviewKpisSkeleton />}>
        <OverviewKpis {...range} />
      </Suspense>

      <Suspense key={`charts:${rangeKeyId}`} fallback={<OverviewChartsSkeleton />}>
        <OverviewCharts {...range} />
      </Suspense>

      {/* The activity list is the tall one: the funnel and the status sit beside it. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr]">
        <Suspense fallback={<OverviewFunnelSkeleton />}>
          <OverviewFunnel />
        </Suspense>
        <div className="min-w-0 lg:row-span-2">
          <Suspense fallback={<OverviewRecentActivitySkeleton />}>
            <OverviewRecentActivity />
          </Suspense>
        </div>
        {/* Last on the page: it is the slowest loader (it asks the sign-in service). */}
        <Suspense fallback={<OverviewSystemSnapshotSkeleton />}>
          <OverviewSystemSnapshot />
        </Suspense>
      </div>
    </div>
  )
}
