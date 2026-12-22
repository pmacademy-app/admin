import React from 'react'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { ADMIN_TONES, type AdminTone } from '@/components/admin/ui/tones'
import { formatNumber } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

export interface AdminKpiTrend {
  /** Signed text such as "+12%" or "-3". The sign picks the arrow. */
  value: string
  /** Whether the change is good news. Defaults to true; pass false for more failures, say. */
  positive?: boolean
}

export interface AdminKpiCardProps {
  title: string
  /** `null` means the number could not be read and shows "Unavailable", never 0. */
  value: string | number | null
  /** One short line under the value: what is counted, over which period. */
  subtitle?: string
  /** Leave out or pass `null` when there is nothing to compare with. */
  trend?: AdminKpiTrend | null
  /** The number could not be read. Pass a string to say why; it replaces the subtitle. */
  unavailable?: boolean | string
  icon?: React.ElementType
  /** A tone text class, e.g. `text-admin-info`. Colours the icon and its chip. */
  iconColor?: string
  badgeText?: string
  className?: string
}

function trendLook(trend: AdminKpiTrend): { tone: AdminTone; Arrow: React.ElementType } {
  if (/^[+-]?0(\.0+)?%?$/.test(trend.value)) return { tone: 'neutral', Arrow: ArrowRight }
  return {
    tone: trend.positive === false ? 'danger' : 'success',
    Arrow: trend.value.startsWith('-') ? ArrowDownRight : ArrowUpRight,
  }
}

function TrendPill({ trend }: { trend: AdminKpiTrend }) {
  const { tone, Arrow } = trendLook(trend)
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums', ADMIN_TONES[tone].text)}>
      <Arrow aria-hidden="true" className="size-3.5" />
      {trend.value}
      <span className="sr-only"> compared with the period before</span>
    </span>
  )
}

/** One number: label, value, change and a line saying what it counts. */
export function AdminKpiCard({
  title,
  value,
  subtitle,
  trend,
  unavailable = false,
  icon: Icon,
  iconColor = 'text-admin-accent',
  badgeText,
  className,
}: AdminKpiCardProps) {
  const missing = Boolean(unavailable) || value === null
  const hint = typeof unavailable === 'string' ? unavailable : subtitle

  return (
    <div
      className={cn(
        'min-w-0 rounded-xl border border-admin-border bg-admin-surface p-4 shadow-card sm:p-5',
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-xs font-medium text-admin-fg-muted">{title}</p>
        {Icon && (
          <span className={cn('-my-1 hidden rounded-md bg-current/10 p-1.5 sm:block', iconColor)}>
            <Icon aria-hidden="true" className="size-4" />
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {missing ? (
          <p className="text-lg font-semibold leading-8 text-admin-fg-muted">Unavailable</p>
        ) : (
          <p className="text-2xl font-semibold leading-8 tracking-tight tabular-nums text-admin-fg">
            {typeof value === 'number' ? formatNumber(value) : value}
          </p>
        )}
        {!missing && trend && <TrendPill trend={trend} />}
        {badgeText && (
          <span className="rounded-sm border border-admin-border bg-admin-surface-raised px-1.5 text-xs font-medium tabular-nums text-admin-fg-muted">
            {badgeText}
          </span>
        )}
      </div>

      {hint && <p className="mt-1 text-xs leading-relaxed text-admin-fg-muted">{hint}</p>}
    </div>
  )
}
