import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { BULK_PACE } from '@/components/admin/communications/send-pace'

/** The free plans of the two email services, per day. */
const RESEND_PER_DAY = 100
const BREVO_PER_DAY = 300

/** How many more emails can go out today. */
export function SendingRoom({ resendUsed }: { resendUsed: number | null }) {
  return (
    <AdminSection title="Room for more email today">
      {resendUsed === null ? (
        <p className="text-sm text-admin-fg">Resend did not say how many emails it sent today.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm tabular-nums text-admin-fg">
            {resendUsed} of {RESEND_PER_DAY} sent with Resend today
          </p>
          <AdminProgressBar value={(resendUsed / RESEND_PER_DAY) * 100} label="Resend today" showValue={false} />
        </div>
      )}
      <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">
        Emails for one person go out with Resend. When it is full, they go out with Brevo, which takes {BREVO_PER_DAY} a
        day. Broadcasts, reminders and recaps always go out with Brevo, {BULK_PACE}.
      </p>
    </AdminSection>
  )
}
