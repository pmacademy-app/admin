import React from 'react'
import { Users } from 'lucide-react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { formatNumber } from '@/lib/admin/format'
import type { AdminLearnerStateWeek } from '@/lib/admin/types'

const STATES = [
  { key: 'new', label: 'New', means: 'Signed up that week.' },
  { key: 'active', label: 'Active', means: 'Earned XP that week and is not new or returned.' },
  { key: 'returned', label: 'Returned', means: 'Earned XP that week after 4 weeks with none, and signed up before those 4 weeks.' },
  { key: 'atRisk', label: 'At risk', means: 'Without XP that week, but had some in the 4 weeks before.' },
  { key: 'dormant', label: 'Dormant', means: 'Without XP that week and the 4 weeks before, or never had any.' },
] as const

type Row = { id: string; label: string; values: string[] }

const weekName = (weekStart: string) =>
  `Week of ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${weekStart}T00:00:00Z`))}`

const signed = (change: number) => (change > 0 ? `+${formatNumber(change)}` : change < 0 ? `-${formatNumber(-change)}` : '0')

const COLUMNS: Column<Row>[] = [
  { header: 'Week', cell: (row) => <span className="font-medium text-admin-fg">{row.label}</span> },
  ...STATES.map(({ label }, i): Column<Row> => ({
    header: label,
    headerClassName: 'text-right',
    className: 'text-right tabular-nums',
    cell: (row) => row.values[i],
  })),
]

/** Newest week first, then how the newest week differs from the one before. */
function toRows(weeks: AdminLearnerStateWeek[]): Row[] {
  const newestFirst = [...weeks].reverse()
  const [latest, before] = newestFirst
  const rows = newestFirst.map((week) => ({
    id: week.weekStart,
    label: weekName(week.weekStart),
    values: STATES.map(({ key }) => formatNumber(week[key])),
  }))
  if (!latest || !before) return rows
  return [...rows, { id: 'change', label: 'Change in the newest week', values: STATES.map(({ key }) => signed(latest[key] - before[key])) }]
}

/** Who is new, active, back, slipping or gone, week by week. */
export function LearnerStates({ weeks }: { weeks: AdminLearnerStateWeek[] | null }) {
  return (
    <AdminSection
      title="Learner states by week"
      description="The last 8 full weeks, Monday to Sunday, India time. The period above does not change these."
      icon={Users}
    >
      {weeks ? (
        <AdminDataTable
          label="Learner states by week"
          columns={COLUMNS}
          data={toRows(weeks)}
          keyExtractor={(row) => row.id}
          emptyTitle="No weeks to show yet"
        />
      ) : (
        <AdminLoadWarning message="The learner states could not be loaded, so they are unknown." />
      )}
      <dl className="space-y-1 text-xs text-admin-fg-muted">
        {STATES.map(({ key, label, means }) => (
          <div key={key} className="flex flex-wrap gap-x-1.5">
            <dt className="font-semibold text-admin-fg">{label}:</dt>
            <dd>{means}</dd>
          </div>
        ))}
      </dl>
    </AdminSection>
  )
}
