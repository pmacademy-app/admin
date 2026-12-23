import React from 'react'
import { Filter } from 'lucide-react'
import { ActivationFunnelView } from '@/components/admin/analytics/ActivationFunnelView'
import { AdminDashboardRefreshButton } from '@/components/admin/ui/AdminDashboardRefreshButton'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { formatDateTime } from '@/lib/admin/format'
import { FunnelService } from '@/lib/admin/funnel-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/analytics/funnel')

/** Counted on the server from what learners did, so it also covers people who declined cookies. */
export default async function AdminActivationFunnelPage() {
  const data = await FunnelService.getActivationFunnel()

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Activation funnel"
        description="From signing up to a first finished lesson, and what people do after it."
        icon={Filter}
        actions={
          <>
            {!data.failed && <p className="text-xs text-admin-fg-muted">Counted {formatDateTime(data.generatedAt)}</p>}
            <AdminDashboardRefreshButton tag="admin-activation-funnel" maxAge="5 minutes" />
          </>
        }
      />
      <ActivationFunnelView data={data} />
    </div>
  )
}
