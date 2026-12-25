import * as React from 'react'
import Link from 'next/link'
import { Activity, Mail, MessageSquare, Zap } from 'lucide-react'
import { BudgetHistory } from '@/components/admin/communications/BudgetHistory'
import { describeActivity, type CommunicationActivity } from '@/components/admin/communications/activity-text'
import { AdminAttentionCenter } from '@/components/admin/dashboard/AdminAttentionCenter'
import { AdminAlert, type AdminAlertVariant } from '@/components/admin/ui/AdminAlert'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminEmailQueueMetrics } from '@/lib/admin/communications-service'
import type { EmailBudget } from '@/lib/admin/email-budget'
import type { AdminAttentionItem } from '@/lib/admin/types'
import { formatDateTime } from '@/lib/admin/format'

/** Whether email is going out right now, and where to look when it is not. */
export interface SendingState {
  variant: AdminAlertVariant
  title: string
  description: string
  link?: { href: string; label: string }
}

const ICONS: Record<CommunicationActivity['type'], React.ElementType> = {
  email: Mail,
  contact: MessageSquare,
  notification: Zap,
}

function ActivityList({ items }: { items: CommunicationActivity[] }) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-admin-fg-muted">
        Nothing yet. Emails, contact messages and automatic notes show up here as they happen.
      </p>
    )
  }
  return (
    <ul className="-mx-2 divide-y divide-admin-border">
      {items.map((item) => {
        const Icon = ICONS[item.type]
        const { title, detail } = describeActivity(item)
        return (
          <li key={item.id}>
            <Link
              href={item.href}
              className="focus-inset flex items-start gap-3 rounded-md px-2 py-3 transition-colors hover:bg-admin-bg"
            >
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-admin-fg-subtle" />
              <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-4">
                <span className="block min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block text-sm font-medium text-admin-fg">{title}</span>
                  <span className="block text-xs text-admin-fg-muted">{detail}</span>
                </span>
                <time dateTime={item.timestamp} className="shrink-0 text-xs tabular-nums text-admin-fg-muted">
                  {formatDateTime(item.timestamp)}
                </time>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export interface AdminCommunicationsOverviewProps {
  sending: SendingState
  attention: AdminAttentionItem[]
  /** Some of the attention counts could not be read. */
  isPartial: boolean
  /** `null` when the numbers could not be read. */
  metrics: AdminEmailQueueMetrics | null
  newMessages: number | null
  activity: CommunicationActivity[] | null
  /** The last 14 days of the email allowance, or `null` when it could not be read. */
  budget: EmailBudget | null
}

/** Is email going out, what is waiting for the owner, the last day in numbers, and what just happened. */
export function AdminCommunicationsOverview({
  sending,
  attention,
  isPartial,
  metrics,
  newMessages,
  activity,
  budget,
}: AdminCommunicationsOverviewProps) {
  return (
    <div className="space-y-6">
      <AdminAlert
        variant={sending.variant}
        title={sending.title}
        description={sending.description}
        action={
          sending.link && (
            <Link href={sending.link.href} className={adminButtonClass({ size: 'sm' })}>
              {sending.link.label}
            </Link>
          )
        }
      />

      {isPartial && <AdminLoadWarning message="Some counts could not be loaded, so this list may be incomplete." />}
      <AdminAttentionCenter items={attention} partial={isPartial} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard title="Delivered" value={metrics && metrics.delivered24h} subtitle="Last 24 hours" />
        <AdminKpiCard title="Failed" value={metrics && metrics.failed24h} subtitle="Last 24 hours" />
        <AdminKpiCard
          title="Waiting"
          value={metrics && metrics.pending + metrics.retrying + metrics.processing}
          subtitle="Emails in the queue right now"
        />
        <AdminKpiCard title="New messages" value={newMessages} subtitle="Nobody has answered these yet" />
      </div>

      <BudgetHistory budget={budget} />

      <AdminSection title="Latest activity" icon={Activity}>
        {activity ? <ActivityList items={activity} /> : <AdminLoadWarning message="The activity could not be loaded." />}
      </AdminSection>
    </div>
  )
}
