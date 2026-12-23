import React from 'react'
import { loadDashboardRecentActivity } from '@/lib/admin/dashboard-service'
import { AdminRecentActivityList } from '@/components/admin/dashboard/AdminRecentActivityList'

/** The latest things learners did. Not range-scoped. */
export async function OverviewRecentActivity() {
  const { recentActivity, failed } = await loadDashboardRecentActivity()

  return <AdminRecentActivityList items={recentActivity} failed={failed} />
}
