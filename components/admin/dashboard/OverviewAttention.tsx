import React from 'react'
import { loadDashboardAttention } from '@/lib/admin/dashboard-service'
import { AdminAttentionCenter } from '@/components/admin/dashboard/AdminAttentionCenter'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'

/** "Needs Attention" block. Streams on its own; a failed load shows a warning in this block only. */
export async function OverviewAttention() {
  const { attention, failed } = await loadDashboardAttention()

  return (
    <div className="space-y-3">
      {failed && <AdminLoadWarning message="Some counts could not be loaded, so this list may be incomplete." />}
      <AdminAttentionCenter items={attention} />
    </div>
  )
}
