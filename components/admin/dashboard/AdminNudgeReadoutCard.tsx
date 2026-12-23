import { CheckCircle2, CircleDashed } from 'lucide-react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { formatNumber } from '@/lib/admin/format'
import { NUDGE_RETIRE_MIN_TREATED, type AdminNudgeReadout } from '@/lib/admin/nudge-readout'
import type { ProofNudgeKey } from '@/lib/growth/proof-nudges'

/** What each email asks for. Nobody stores when a portfolio went public, so that one has no time limit. */
const GOALS: Record<ProofNudgeKey, string> = {
  'nudge.portfolio_ready': 'Counts people whose portfolio is public now.',
  'nudge.fellow_eligible': 'Counts people who asked for the Fellow title within 14 days.',
}

/** A share of a group, or words when the group is empty: 0% would claim that nobody did it. */
const share = (rate: number, groupSize: number) => (groupSize === 0 ? 'No group yet' : `${(rate * 100).toFixed(1)}%`)

/** A difference between two shares in percentage points, always signed. */
export function formatLift(lift: number): string {
  const rounded = Math.round(lift * 1000) / 10
  if (rounded === 0) return '0.0 points'
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(1)} points`
}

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
  { header: 'Left out on purpose', cell: ({ heldOut }) => formatNumber(heldOut), ...right },
  { header: 'Did it, with the email', cell: ({ treatedRate, sent }) => share(treatedRate, sent), ...right },
  { header: 'Did it, without it', cell: ({ holdoutRate, heldOut }) => share(holdoutRate, heldOut), ...right },
  {
    header: 'Difference',
    cell: ({ lift, liftAvailable }) => (liftAvailable === false ? 'Nothing to compare yet' : formatLift(lift)),
    ...right,
  },
]

interface AdminNudgeReadoutCardProps {
  nudges: AdminNudgeReadout[]
  /** Both emails did well enough to replace the campaigns that are sent by hand. */
  retireReady: boolean
  /** The numbers could not be read, so the counts are not real. */
  failed?: boolean
}

/** Do the next-step emails work? People who got one next to people who were left out on purpose. */
export function AdminNudgeReadoutCard({ nudges, retireReady, failed = false }: AdminNudgeReadoutCardProps) {
  if (failed) return <AdminLoadWarning message="The numbers of the next-step emails could not be loaded." />
  const Icon = retireReady ? CheckCircle2 : CircleDashed

  return (
    <section aria-labelledby="nudge-readout-heading" className="space-y-3">
      <div>
        <h3 id="nudge-readout-heading" className="text-sm font-semibold text-admin-fg">
          Next-step emails
        </h3>
        <p className="mt-0.5 text-xs text-admin-fg-muted">
          How many people did what the email asks for, with the email and without it.
        </p>
      </div>
      <AdminDataTable label="Next-step emails, all time" columns={COLUMNS} data={nudges} keyExtractor={({ key }) => key} />
      <p className="flex items-start gap-2 text-xs text-admin-fg">
        <Icon
          className={`mt-px h-3.5 w-3.5 shrink-0 ${retireReady ? 'text-admin-success' : 'text-admin-fg-muted'}`}
          aria-hidden="true"
        />
        {retireReady
          ? 'You can stop sending these campaigns by hand. Both emails reached enough people and did better than no email.'
          : `Keep sending these campaigns by hand for now. Each email first has to reach ${NUDGE_RETIRE_MIN_TREATED} people and do better than no email.`}
      </p>
    </section>
  )
}
