import React from 'react'
import { FlaskConical } from 'lucide-react'
import { ExperimentReadoutView } from '@/components/admin/analytics/ExperimentReadoutView'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { ExperimentReadoutService } from '@/lib/admin/experiment-readout-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/analytics/experiments')

/** There is no API route for this on purpose: learners must not be able to see the groups. */
export default async function AdminExperimentReadoutPage() {
  const data = await ExperimentReadoutService.getReadout()

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Experiments"
        description="Changes tried with part of the learners, and how both groups did."
        icon={FlaskConical}
      />
      <ExperimentReadoutView data={data} />
    </div>
  )
}
