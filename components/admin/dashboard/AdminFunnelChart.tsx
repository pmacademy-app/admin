import React from 'react'
import { Funnel } from 'lucide-react'
import { BarList } from '@/components/admin/dashboard/BarList'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import type { AdminFunnelStage } from '@/lib/admin/types'
import { pluralize } from '@/lib/admin/format'

/** How many people reached each step since launch. Every bar is a share of the first step. */
export function AdminFunnelChart({
  stages,
  failed = false,
  explain = {},
}: {
  stages: AdminFunnelStage[]
  failed?: boolean
  /** One sentence per step, by its key. */
  explain?: Record<string, string>
}) {
  return (
    <AdminSection
      title="How far learners get"
      description="People at each step since launch, as a share of everyone who signed up."
      icon={Funnel}
    >
      {failed ? (
        <AdminErrorState title="The steps could not be loaded" className="py-10" />
      ) : stages.some((stage) => stage.count > 0) ? (
        <BarList
          label="Steps"
          rows={stages.map((stage) => ({
            key: stage.key,
            label: stage.label,
            value: pluralize(stage.count, 'person', 'people'),
            note: `${stage.pctOverall}%`,
            length: stage.pctOverall,
            hint: explain[stage.key],
          }))}
        />
      ) : (
        <AdminEmptyState
          icon={Funnel}
          title="Nobody has signed up yet"
          description="The steps appear here once people start learning."
          className="py-10"
        />
      )}
    </AdminSection>
  )
}
