import { AdminLifecyclePreviewButton } from '@/components/admin/communications/AdminLifecyclePreviewButton'
import { emailName } from '@/components/admin/communications/automation-copy'
import { AdminNudgeReadoutCard } from '@/components/admin/dashboard/AdminNudgeReadoutCard'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminLifecycleMetrics, AdminLifecycleSequenceMetric } from '@/lib/admin/communications-service'
import { formatNumber } from '@/lib/admin/format'

const countColumn = (
  header: string,
  key: 'treated' | 'delivered' | 'failed'
): Column<AdminLifecycleSequenceMetric> => ({
  header,
  headerClassName: 'text-right',
  className: 'text-right tabular-nums',
  cell: (sequence) => formatNumber(sequence[key]),
})

const COLUMNS: Column<AdminLifecycleSequenceMetric>[] = [
  { header: 'Email', cell: ({ key }) => <span className="font-medium text-admin-fg">{emailName(key)}</span> },
  countColumn('Queued', 'treated'),
  countColumn('Delivered', 'delivered'),
  countColumn('Failed', 'failed'),
]

/** Did the come-back emails and the nudges do anything? */
export function AutomationResults({ metrics }: { metrics: AdminLifecycleMetrics | null }) {
  return (
    <AdminSection
      title="Do these emails work?"
      description="How many emails went out, and what people did after the next-step ones."
    >
      <AdminLifecyclePreviewButton />
      {!metrics || metrics.sequencesFailed ? (
        <AdminLoadWarning message="The numbers of the come-back emails could not be loaded." />
      ) : (
        <AdminDataTable
          label="Come-back emails, all time"
          columns={COLUMNS}
          data={metrics.sequences}
          keyExtractor={(sequence) => sequence.key}
          emptyTitle="No come-back emails yet"
        />
      )}
      {metrics && (
        <AdminNudgeReadoutCard
          nudges={metrics.nudges.map((nudge) => ({ ...nudge, name: emailName(nudge.key) }))}
          failed={metrics.nudgesFailed}
        />
      )}
    </AdminSection>
  )
}
