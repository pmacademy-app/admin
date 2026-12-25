import { AdminLifecyclePreviewButton } from '@/components/admin/communications/AdminLifecyclePreviewButton'
import { emailName } from '@/components/admin/communications/automation-copy'
import { AdminNudgeReadoutCard } from '@/components/admin/dashboard/AdminNudgeReadoutCard'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminLifecycleMetrics, AdminLifecycleSequenceMetric } from '@/lib/admin/communications-service'
import { formatNumber } from '@/lib/admin/format'

type Email = AdminLifecycleSequenceMetric

const share = (count: number, of: number) => `${formatNumber(count)} (${Math.round((count / of) * 100)}%)`

const column = (header: string, cell: (email: Email) => string): Column<Email> => ({
  header,
  headerClassName: 'text-right',
  className: 'text-right tabular-nums',
  cell,
})

const COLUMNS: Column<Email>[] = [
  { header: 'Email', cell: ({ key }) => <span className="font-medium text-admin-fg">{emailName(key)}</span> },
  column('Delivered', (email) => formatNumber(email.delivered)),
  column('Clicked', ({ clicked, delivered }) =>
    clicked === null ? 'Click tracking may be off in Brevo' : delivered === 0 ? '0' : share(clicked, delivered)
  ),
  column('Unsubscribed', (email) => formatNumber(email.unsubscribed)),
  column('Came back in 3 days', ({ cameBack, judged, delivered }) =>
    judged > 0 ? share(cameBack, judged) : delivered > 0 ? 'Too soon to say' : '0'
  ),
  column('Failed', (email) => formatNumber(email.failed)),
]

/** Did the come-back emails and the nudges do anything? */
export function AutomationResults({ metrics }: { metrics: AdminLifecycleMetrics | null }) {
  return (
    <AdminSection
      title="Do these emails work?"
      description="What each email did in the last 30 days, and what people did after the next-step ones."
    >
      <AdminLifecyclePreviewButton />
      {!metrics || metrics.sequencesFailed ? (
        <AdminLoadWarning message="The email results could not be loaded, so they are unknown." />
      ) : (
        <>
          <AdminDataTable
            label="Email results, last 30 days"
            columns={COLUMNS}
            data={metrics.sequences}
            keyExtractor={(email) => email.key}
            emptyTitle="No emails in the last 30 days"
          />
          <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">
            An unsubscribe or spam report counts for the last email delivered to that address in the 3 days before it.
            Came back means the learner earned XP between 1 hour and 3 days after delivery. Emails delivered less than 3 days ago are
            left out of that percent.
          </p>
        </>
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
