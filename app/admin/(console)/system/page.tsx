import React, { Suspense } from 'react'
import { Activity, AlertTriangle, ScrollText, ShieldAlert } from 'lucide-react'
import { AdminSystemAlertsView } from '@/components/admin/system/AdminSystemAlertsView'
import { AdminSystemAuditView } from '@/components/admin/system/AdminSystemAuditView'
import { AdminSystemErrorsView } from '@/components/admin/system/AdminSystemErrorsView'
import { AdminSystemHealthWorkspace } from '@/components/admin/system/AdminSystemHealthWorkspace'
import { SystemHealthSkeleton } from '@/components/admin/system/SystemHealthSkeleton'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminLinkTabs } from '@/components/admin/ui/AdminTabs'
import { loadOpsSignals } from '@/lib/admin/ops-signals'
import { SystemService } from '@/lib/admin/system-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/system')

const TABS = [
  { id: 'health', label: 'Health', icon: <Activity /> },
  { id: 'alerts', label: 'Alerts', icon: <ShieldAlert /> },
  { id: 'errors', label: 'Errors', icon: <AlertTriangle /> },
  { id: 'audit', label: 'Audit log', icon: <ScrollText /> },
] as const

/** None of these throws: a check that could not be read comes back as unknown. */
async function HealthTab() {
  const [overview, serviceDetails, authHealth] = await Promise.all([
    SystemService.getHealthOverview(),
    SystemService.getServiceDetails(),
    SystemService.getAuthHealthTelemetry(),
  ])
  return <AdminSystemHealthWorkspace overview={overview} serviceDetails={serviceDetails} authHealth={authHealth} />
}

/** Health is read here. The three lists fetch their own rows, so a filter never reloads the page. */
export default async function AdminSystemPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [params, signals] = await Promise.all([searchParams, loadOpsSignals()])
  const active = TABS.find((tab) => tab.id === params.tab)?.id ?? 'health'

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="System"
        description="Whether everything is running, what failed, and who changed what."
        icon={Activity}
      />
      <AdminLinkTabs
        label="System sections"
        active={active}
        tabs={TABS.map((tab) => ({
          ...tab,
          href: `/admin/system?tab=${tab.id}`,
          // The number in the sidebar, from the same read.
          count: tab.id === 'alerts' ? signals.attention.systemAlerts : undefined,
        }))}
      />

      {active === 'health' && (
        <Suspense fallback={<SystemHealthSkeleton />}>
          <HealthTab />
        </Suspense>
      )}
      {active === 'alerts' && <AdminSystemAlertsView />}
      {active === 'errors' && <AdminSystemErrorsView />}
      {active === 'audit' && <AdminSystemAuditView />}
    </div>
  )
}
