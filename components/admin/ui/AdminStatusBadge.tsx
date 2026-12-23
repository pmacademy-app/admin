import React from 'react'
import { AlertTriangle, Clock } from 'lucide-react'
import { ADMIN_TONES, type AdminTone } from '@/components/admin/ui/tones'
import { humanizeKey } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

/** Every status the console shows, and the tone it reads in. Unknown ones are neutral. */
const STATUS_TONES = {
  // Finished well, or running as it should.
  success: 'success',
  published: 'success',
  healthy: 'success',
  delivered: 'success',
  active: 'success',
  approved: 'success',
  sent: 'success',
  completed: 'success',
  resolved: 'success',
  replied: 'success',
  // Someone or something still has to act.
  warning: 'warning',
  pending: 'warning',
  processing: 'warning',
  retrying: 'warning',
  // Under way, nothing to do.
  info: 'info',
  draft: 'info',
  scheduled: 'info',
  submitted: 'info',
  in_progress: 'info',
  // Failed.
  danger: 'danger',
  error: 'danger',
  critical: 'danger',
  unhealthy: 'danger',
  failed: 'danger',
  rejected: 'danger',
  dead_letter: 'danger',
  // Out of play.
  neutral: 'neutral',
  archived: 'neutral',
  paused: 'neutral',
  expired: 'neutral',
  cancelled: 'neutral',
  skipped: 'neutral',
  unmonitored: 'neutral',
  learner: 'neutral',
  admin: 'accent',
} satisfies Record<string, AdminTone>

/** The statuses with a tone of their own. */
export type AdminStatusVariant = keyof typeof STATUS_TONES

const isKnownStatus = (status: string): status is AdminStatusVariant => status in STATUS_TONES

/** These read at a glance from an icon instead of the dot. */
const STATUS_ICONS: Partial<Record<string, React.ElementType>> = {
  warning: AlertTriangle,
  pending: Clock,
  processing: Clock,
}

export interface AdminStatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** A known status picks the tone and the default label. */
  status: string
  /** Visible text. Without it the status itself is shown, humanised. */
  label?: string
  /** Overrides the tone, for a status word that is good in one place and bad in another. */
  tone?: AdminTone
  dot?: boolean
}

export function AdminStatusBadge({
  status,
  label,
  tone,
  dot = true,
  className,
  ...props
}: AdminStatusBadgeProps) {
  const key = status.toLowerCase()
  const classes = ADMIN_TONES[tone ?? (isKnownStatus(key) ? STATUS_TONES[key] : 'neutral')]
  const Icon = STATUS_ICONS[key]

  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium',
        classes.surface,
        classes.text,
        className
      )}
      {...props}
    >
      {dot && Icon && <Icon className="size-3 shrink-0" aria-hidden="true" />}
      {dot && !Icon && <span className={cn('size-1.5 shrink-0 rounded-full', classes.dot)} aria-hidden="true" />}
      <span className="block truncate first-letter:uppercase">{label || humanizeKey(status)}</span>
    </span>
  )
}
