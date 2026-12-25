import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { BULK_PACE } from '@/components/admin/communications/send-pace'
import type { EmailBudget } from '@/lib/admin/email-budget'
import { formatNumber } from '@/lib/admin/format'

function Used({ used, limit, what }: { used: number; limit: number; what: string }) {
  return (
    <div className="space-y-2">
      <p className="text-sm tabular-nums text-admin-fg">
        {formatNumber(used)} of {formatNumber(limit)} {what}
      </p>
      <AdminProgressBar value={(used / limit) * 100} label={what} showValue={false} />
    </div>
  )
}

/** How many more emails can go out today. `null` when the numbers could not be read. */
export function SendingRoom({ budget }: { budget: EmailBudget | null }) {
  const today = budget?.days.at(-1)
  return (
    <AdminSection title="Room for more email today">
      {budget && today ? (
        <div className="space-y-4">
          <Used used={today.regular} limit={budget.regularPerDay} what="regular emails sent today" />
          <Used used={budget.resendThisMonth} limit={budget.resendPerMonth} what="sent with Resend this month" />
          <p className="text-sm tabular-nums text-admin-fg">
            {formatNumber(today.important)} account and result emails sent today. {formatNumber(today.room)} sends are
            still free, and {budget.reserve} a day are always kept for these.
          </p>
        </div>
      ) : (
        <p className="text-sm text-admin-fg">Today’s numbers could not be read. Reload the page in a minute.</p>
      )}
      <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">
        Regular emails are reminders, recaps, come-back emails, badges and broadcasts. One learner gets at most 1 a day
        and 3 a week. Broadcasts go out with Brevo, {BULK_PACE}. The day starts again at 5:30 AM India time.
      </p>
    </AdminSection>
  )
}
