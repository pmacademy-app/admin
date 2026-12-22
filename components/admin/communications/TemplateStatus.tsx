import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminTone } from '@/components/admin/ui/tones'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'

export type TemplateState = Pick<AdminTemplateListItem, 'sendable' | 'notSendableReason' | 'isCritical'> & {
  /** `null` when the switches could not be read. */
  isPaused?: boolean | null
}

function describeState(template: TemplateState): { label: string; tone: AdminTone; reason?: string } {
  // First, because a sign-in email that only the learner can ask for also counts as not sendable.
  if (template.isCritical) return { label: 'Always on', tone: 'success', reason: template.notSendableReason }
  if (!template.sendable) {
    return { label: 'Cannot be sent', tone: 'neutral', reason: template.notSendableReason }
  }
  if (template.isPaused == null) {
    return { label: 'Unknown', tone: 'warning', reason: 'Could not check whether it is paused.' }
  }
  return template.isPaused
    ? { label: 'Paused', tone: 'warning', reason: 'Nobody gets it until you resume it.' }
    : { label: 'On', tone: 'success' }
}

/** Whether an email can go out, and why not. */
export function TemplateStatus({ template, explain = false }: { template: TemplateState; explain?: boolean }) {
  const { label, tone, reason } = describeState(template)
  const badge = <AdminStatusBadge status={label} label={label} tone={tone} />
  if (!explain || !reason) return badge
  return (
    <div className="space-y-1">
      {badge}
      <p className="text-admin-fg-muted">{reason}</p>
    </div>
  )
}
