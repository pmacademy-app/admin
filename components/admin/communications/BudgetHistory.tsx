import React from 'react'
import { TriangleAlert } from 'lucide-react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { EmailBudget, EmailBudgetDay } from '@/lib/admin/email-budget'
import { formatNumber } from '@/lib/admin/format'

const dayName = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

const right = { headerClassName: 'text-right', className: 'text-right tabular-nums' }

const columns = (regularPerDay: number): Column<EmailBudgetDay>[] => [
  { header: 'Day (UTC)', cell: ({ date }) => <span className="font-medium text-admin-fg">{dayName(date)}</span> },
  { header: 'Regular', ...right, cell: (day) => `${formatNumber(day.regular)} of ${formatNumber(regularPerDay)}` },
  { header: 'Important', ...right, cell: (day) => formatNumber(day.important) },
  {
    header: 'Sends left',
    ...right,
    cell: (day) =>
      day.isLow ? (
        <span className="inline-flex items-center gap-1 font-semibold text-admin-danger">
          <TriangleAlert aria-hidden="true" className="size-3.5" />
          {formatNumber(day.room)}
          <span className="sr-only">, running low</span>
        </span>
      ) : (
        formatNumber(day.room)
      ),
  },
]

export function BudgetHistory({ budget }: { budget: EmailBudget | null }) {
  return (
    <AdminSection
      title="Email allowance, last 14 days"
      description="Days are counted in UTC, so each one starts at 5:30 AM India time. A warning mark means few sends were left."
    >
      {budget ? (
        <AdminDataTable
          label="Email allowance by day"
          columns={columns(budget.regularPerDay)}
          data={[...budget.days].reverse()}
          keyExtractor={(day) => day.date}
          emptyTitle="No days to show yet"
        />
      ) : (
        <AdminLoadWarning message="The email allowance could not be read, so these days are unknown." />
      )}
    </AdminSection>
  )
}
