import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { formatNumber } from '@/lib/admin/format'
import type { AdminNudgeReadout } from '@/lib/admin/nudge-readout'
import type { ProofNudgeKey } from '@/lib/growth/proof-nudges'

/** What each email asks for. Nobody stores when a portfolio went public, so that one has no time limit. */
const GOALS: Record<ProofNudgeKey, string> = {
  'nudge.portfolio_ready': 'Counts people whose portfolio is public now.',
  'nudge.fellow_eligible': 'Counts people who asked for the Fellow title within 14 days.',
}

/** A share of a group, or words when the group is empty: 0% would claim that nobody did it. */
const share = (rate: number, groupSize: number) => (groupSize === 0 ? 'Nobody got it yet' : `${(rate * 100).toFixed(1)}%`)

const right = { headerClassName: 'text-right', className: 'text-right tabular-nums' }

const COLUMNS: Column<AdminNudgeReadout>[] = [
  {
    header: 'Email',
    cell: ({ key, name }) => (
      <>
        <span className="font-medium text-admin-fg">{name}</span>
        <span className="block text-xs text-admin-fg-muted">{GOALS[key]}</span>
      </>
    ),
  },
  { header: 'Got it', cell: ({ sent }) => formatNumber(sent), ...right },
  { header: 'Reminded', cell: ({ reminded }) => formatNumber(reminded), ...right },
  { header: 'Did it', cell: ({ treatedRate, sent }) => share(treatedRate, sent), ...right },
]

interface AdminNudgeReadoutCardProps {
  nudges: AdminNudgeReadout[]
  /** The numbers could not be read, so the counts are not real. */
  failed?: boolean
}

/** Do the next-step emails work? How many people who got one did what it asks. */
export function AdminNudgeReadoutCard({ nudges, failed = false }: AdminNudgeReadoutCardProps) {
  if (failed) return <AdminLoadWarning message="The numbers of the next-step emails could not be loaded." />

  return (
    <section aria-labelledby="nudge-readout-heading" className="space-y-3">
      <div>
        <h3 id="nudge-readout-heading" className="text-sm font-semibold text-admin-fg">
          Next-step emails
        </h3>
        <p className="mt-0.5 text-xs text-admin-fg-muted">How many people did what the email asks for.</p>
      </div>
      <AdminDataTable label="Next-step emails, all time" columns={COLUMNS} data={nudges} keyExtractor={({ key }) => key} />
    </section>
  )
}
