import React from 'react'
import { loadDashboardFunnel } from '@/lib/admin/dashboard-service'
import { AdminFunnelChart } from '@/components/admin/dashboard/AdminFunnelChart'

/** The learner journey since launch. Not range-scoped. */
export async function OverviewFunnel() {
  const { funnel, failed } = await loadDashboardFunnel()

  return <AdminFunnelChart stages={funnel} failed={failed} />
}
