import React from 'react'
import { UserPlus } from 'lucide-react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { formatNumber } from '@/lib/admin/format'
import type { AdminSignupSource } from '@/lib/admin/types'

const number = (header: string, value: (row: AdminSignupSource) => string): Column<AdminSignupSource> => ({
  header,
  headerClassName: 'text-right',
  className: 'text-right tabular-nums',
  cell: value,
})

const COLUMNS: Column<AdminSignupSource>[] = [
  { header: 'Source', cell: ({ source }) => <span className="font-medium text-admin-fg">{source}</span> },
  number('Signups', (row) => formatNumber(row.signups)),
  number('Finished a first lesson', (row) => formatNumber(row.finished)),
  number('Percent', (row) => `${Math.round((row.finished / row.signups) * 100)}%`),
]

export function SignupSources({ sources, dates }: { sources: AdminSignupSource[] | null; dates: string }) {
  return (
    <AdminSection
      title="Where signups come from"
      description={`People who signed up ${dates}, and how many have finished a first lesson by now. The source is the utm_source of the link they used.`}
      icon={UserPlus}
    >
      {sources ? (
        <AdminDataTable
          label="Signup sources"
          columns={COLUMNS}
          data={sources}
          keyExtractor={(row) => row.source}
          emptyTitle="No signups in this period"
          emptyDescription="Pick a longer period to see sources."
        />
      ) : (
        <AdminLoadWarning message="The signup sources could not be loaded, so they are unknown." />
      )}
    </AdminSection>
  )
}
