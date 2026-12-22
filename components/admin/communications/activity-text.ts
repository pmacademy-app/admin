import { emailName } from '@/components/admin/communications/automation-copy'
import { CONTACT_STATUSES } from '@/components/admin/communications/contact-message'
import { EMAIL_STATUSES, explainSkip } from '@/components/admin/communications/email-status'
import { humanizeKey } from '@/lib/admin/format'
import type { AdminCommunicationsOverview } from '@/lib/admin/communications-service'

export type CommunicationActivity = AdminCommunicationsOverview['recentActivity'][number]

/** "user_preference_disabled:marketing" and "lifecycle_holdout:x" say why nothing was sent. */
export function describeSkip(reason: string): string {
  if (/^user_(preference_)?disabled/.test(reason)) return 'They turned these off'
  if (/^(lifecycle|nudge)_holdout/.test(reason)) return 'In the comparison group'
  return explainSkip(reason)?.replace(/\.$/, '') ?? humanizeKey(reason)
}

const labelIn = (statuses: Record<string, { label: string }>, status: string) =>
  statuses[status]?.label ?? humanizeKey(status)

/** A line of the activity list in plain words. The service gives "who · status" with raw keys. */
export function describeActivity({ type, title, detail }: CommunicationActivity): { title: string; detail: string } {
  const parts = detail.split(' · ')
  const last = parts.pop() ?? ''
  const who = parts.join(' · ')
  if (type === 'email') return { title: emailName(title), detail: `${who}. ${labelIn(EMAIL_STATUSES, last)}.` }
  if (type === 'contact') return { title, detail: `${who}. ${labelIn(CONTACT_STATUSES, last)}.` }
  return { title: humanizeKey(title), detail: who ? `Not sent. ${describeSkip(last)}.` : 'Handled by the learner site.' }
}
