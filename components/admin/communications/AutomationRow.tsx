import * as React from 'react'
import Link from 'next/link'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { AdminToggle } from '@/components/admin/ui/AdminToggle'
import { EMAIL_COPY } from '@/components/admin/communications/automation-copy'
import type { EmailAutomationMeta } from '@/lib/notifications/automations/types'
import { formatDateTime, formatNumber } from '@/lib/admin/format'
import { isWeeklyEmail } from '@/lib/growth/weekly-emails'

/** What an email did in the last 30 days, broadcasts left out. */
export interface EmailActivity {
  delivered: number
  /** When the newest of them was queued. */
  lastAt: string | null
}

function describeActivity(activity: EmailActivity | null): string {
  if (!activity) return 'The last 30 days could not be counted.'
  if (activity.delivered === 0) return 'None delivered in the last 30 days.'
  return `${formatNumber(activity.delivered)} delivered in the last 30 days, the last one ${formatDateTime(activity.lastAt)}.`
}

export interface AutomationRowProps {
  automation: EmailAutomationMeta
  isOn: boolean
  /** The settings could not be read, so nobody knows whether it is on. */
  isUnknown: boolean
  isBusy: boolean
  activity: EmailActivity | null
  onSwitch: (enabled: boolean) => void
  /** More about this one, e.g. its last run. */
  children?: React.ReactNode
}

function Switch({ automation, isOn, isUnknown, isBusy, onSwitch }: Omit<AutomationRowProps, 'activity' | 'children'>) {
  const { key, isCritical, isDeferred } = automation
  if (isCritical) return <AdminStatusBadge status="on" label="Always on" tone="success" />
  if (isDeferred) return <AdminStatusBadge status="off" label="Not in use" tone="neutral" />
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-xs font-medium text-admin-fg-muted">{isUnknown ? 'Unknown' : isOn ? 'On' : 'Off'}</span>
      <AdminToggle
        aria-label={EMAIL_COPY[key].name}
        pressed={isOn && !isUnknown}
        disabled={isUnknown}
        busy={isBusy}
        onPressedChange={onSwitch}
      />
    </div>
  )
}

/** One automatic email: who gets it and when, what it did lately, and its switch. */
export function AutomationRow({ activity, children, ...row }: AutomationRowProps) {
  const { key, isDeferred } = row.automation
  const { name, who } = EMAIL_COPY[key]
  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-medium text-admin-fg">{name}</h3>
          <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">{who}</p>
          {!isDeferred && (
            <p className="text-xs leading-relaxed tabular-nums text-admin-fg-muted">{describeActivity(activity)}</p>
          )}
          {isWeeklyEmail(key) && (
            <Link
              href={`/admin/communications/templates/${key}`}
              aria-label={`Edit the text of ${name}`}
              className="inline-block py-1 text-xs font-medium text-admin-accent hover:underline"
            >
              Edit text
            </Link>
          )}
        </div>
        <div className="shrink-0">
          <Switch {...row} />
        </div>
      </div>
      {children}
    </li>
  )
}
