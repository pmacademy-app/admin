import React from 'react'
import { loadDashboardSystemSnapshot } from '@/lib/admin/dashboard-service'
import { AdminSystemSnapshot } from '@/components/admin/dashboard/AdminSystemSnapshot'

/** Is everything running. The slowest block (it asks the sign-in service), so it sits last on the page. */
export async function OverviewSystemSnapshot() {
  const { systemSnapshot, failed } = await loadDashboardSystemSnapshot()

  return <AdminSystemSnapshot items={systemSnapshot} failed={failed} />
}
