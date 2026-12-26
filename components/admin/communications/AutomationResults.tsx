import { AdminLifecyclePreviewButton } from '@/components/admin/communications/AdminLifecyclePreviewButton'
import { emailName } from '@/components/admin/communications/automation-copy'
import { AdminNudgeReadoutCard } from '@/components/admin/dashboard/AdminNudgeReadoutCard'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { MeasuredBody, countOf, countOrNone, total, weekName } from '@/components/admin/ui/measured'
import type { AdminLifecycleMetrics, AdminLifecycleSequenceMetric } from '@/lib/admin/communications-service'
import { formatNumber } from '@/lib/admin/format'
import type { WeeklyRow } from '@/lib/admin/measurement'

type Email = AdminLifecycleSequenceMetric

/** Fewer delivered and judged emails than this and a percentage says little. */
const ENOUGH_TO_JUDGE = 30
const NOT_YET = 'Not collected yet'

const share = (count: number | null, of: number) =>
  count === null ? NOT_YET : of === 0 ? '0' : `${formatNumber(count)} (${Math.round((count / of) * 100)}%)`

/** `of` 0 with emails delivered means none is old enough. */
const after = (count: number | null, of: number, delivered: number) =>
  of === 0 && delivered > 0 && count !== null ? 'Too soon to say' : share(count, of)

function column<T>(header: string, cell: (row: T) => string): Column<T> {
  return { header, headerClassName: 'text-right', className: 'text-right tabular-nums', cell }
}

const NAME: Column<Email> = {
  header: 'Email',
  cell: ({ key, delivered, judged }) => (
    <span className="font-medium text-admin-fg">
      {emailName(key)}
      {delivered > 0 && judged < ENOUGH_TO_JUDGE && (
        <span className="block text-xs font-normal text-admin-fg-muted">Too few to judge</span>
      )}
    </span>
  ),
}

const COLUMNS: Column<Email>[] = [
  NAME,
  column('Delivered', (email) => formatNumber(email.delivered)),
  column('Clicked', (email) => share(email.clicked, email.delivered)),
  column('Signed in', (email) => share(email.signedIn, email.delivered)),
  column('Studied within 3 days', (email) => after(email.cameBack, email.judged, email.delivered)),
  column('Studying in week 2', (email) => after(email.studiedSecondWeek, email.judged14, email.delivered)),
  column('Unsubscribed', (email) => formatNumber(email.unsubscribed)),
  column('Failed', (email) => formatNumber(email.failed)),
]

const GROUP_COLUMNS: Column<Email>[] = [
  NAME,
  column('Clicked and signed in', (email) => share(email.signedIn, email.delivered)),
  column('Clicked, never signed in', (email) => share(email.neverSignedIn, email.delivered)),
  column('Signed in, did not study', (email) => after(email.signedInNoStudy, email.judged, email.delivered)),
  column('Studied without clicking', (email) => after(email.cameBackWithoutClick, email.judged, email.delivered)),
]

const signedIn = (row: WeeklyRow) => {
  const [before, then] = [total(row, 'clickedSignedInAlready'), total(row, 'clickedThenSignedIn')]
  return before === null || then === null ? null : before + then
}

const HISTORY_COLUMNS: Column<WeeklyRow>[] = [
  { header: 'Week', cell: (row) => <span className="font-medium text-admin-fg">{weekName(row)}</span> },
  column('Delivered', (row) => countOrNone(total(row, 'delivered'))),
  column('Clicked', (row) => countOf(total(row, 'clicked'), total(row, 'delivered'))),
  column('Signed in', (row) => countOf(signedIn(row), total(row, 'delivered'))),
  column('Studied within 3 days', (row) => countOf(total(row, 'studied3'), total(row, 'judged3'))),
  column('Studying in week 2', (row) => countOf(total(row, 'studiedSecondWeek'), total(row, 'judged14'))),
  column('Unsubscribed', (row) => countOrNone(total(row, 'unsubscribed'))),
]

function History({ rows }: { rows: WeeklyRow[] }) {
  if (rows.length === 0) return <p className="text-xs text-admin-fg-muted">No weeks saved yet.</p>
  return [...new Set(rows.map((row) => row.name))].sort().map((name) => {
    const label = emailName(name.replace(/^email:/, ''))
    return (
      <details key={name}>
        <summary className="cursor-pointer py-1 text-sm text-admin-fg">{label}</summary>
        <AdminDataTable
          label={`Weekly history, ${label}`}
          columns={HISTORY_COLUMNS}
          data={rows.filter((row) => row.name === name)}
          keyExtractor={(row) => row.weekStart}
        />
      </details>
    )
  })
}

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
          <AdminDataTable
            label="Who did what after an email, last 30 days"
            columns={GROUP_COLUMNS}
            data={metrics.sequences.filter((email) => email.delivered > 0)}
            keyExtractor={(email) => email.key}
            emptyTitle="No emails in the last 30 days"
          />
          <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">
            Clicked is a visit we recorded or a click Brevo reported. Sign-ins come from our record only, so the two
            sign-in groups can add up to less than Clicked. Studied means XP, not counting referrals and resets,
            between 1 hour and 3 days after delivery, and week 2 is 7 to 14 days after. Percentages of clicks and
            sign-ins are of delivered emails. Study percentages are of the emails old enough to judge. An unsubscribe
            or spam report counts for the last email delivered to that address in the 3 days before it.
          </p>
        </>
      )}
      {metrics && (
        <>
          <h3 className="text-sm font-semibold text-admin-fg">Weekly history</h3>
          <p className="text-xs text-admin-fg-muted">
            Saved counts, kept for good. Clicked here counts only visits we recorded. A week stops changing after about
            four weeks.
          </p>
          <MeasuredBody value={metrics.history}>{(rows) => <History rows={rows} />}</MeasuredBody>
          <AdminNudgeReadoutCard
            nudges={metrics.nudges.map((nudge) => ({ ...nudge, name: emailName(nudge.key) }))}
            failed={metrics.nudgesFailed}
          />
        </>
      )}
    </AdminSection>
  )
}
