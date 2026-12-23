import React from 'react'
import { AlertTriangle, CheckCircle2, Info, Lightbulb, XCircle } from 'lucide-react'
import { ADMIN_TONES, type AdminTone } from '@/components/admin/ui/tones'
import { cn } from '@/lib/utils'

export type AdminAlertVariant = 'info' | 'success' | 'warning' | 'danger' | 'tip'

const VARIANTS: Record<AdminAlertVariant, { tone: AdminTone; icon: React.ElementType }> = {
  info: { tone: 'info', icon: Info },
  success: { tone: 'success', icon: CheckCircle2 },
  warning: { tone: 'warning', icon: AlertTriangle },
  danger: { tone: 'danger', icon: XCircle },
  tip: { tone: 'accent', icon: Lightbulb },
}

export interface AdminAlertProps {
  variant?: AdminAlertVariant
  title: React.ReactNode
  description?: React.ReactNode
  /** One button or link. It wraps under the text on a narrow screen. */
  action?: React.ReactNode
  /**
   * Read the message out when it appears. Set it on a result of something the person just
   * did; leave it off for a banner that is part of the page.
   */
  announce?: boolean
  className?: string
}

/** A message banner: what happened, and what to do about it. */
export function AdminAlert({
  variant = 'info',
  title,
  description,
  action,
  announce = false,
  className,
}: AdminAlertProps) {
  const { tone, icon: Icon } = VARIANTS[variant]
  const classes = ADMIN_TONES[tone]
  const urgent = variant === 'danger' || variant === 'warning'

  return (
    <div
      role={announce ? (urgent ? 'alert' : 'status') : undefined}
      className={cn(
        'flex flex-wrap items-start gap-x-3 gap-y-2.5 rounded-xl border px-4 py-3',
        classes.surface,
        className
      )}
    >
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', classes.text)} />
      <div className="min-w-0 flex-1 basis-48 space-y-0.5 [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold text-admin-fg">{title}</p>
        {description && <div className="text-xs leading-relaxed text-admin-fg-muted">{description}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center self-center">{action}</div>}
    </div>
  )
}
