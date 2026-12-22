import React from 'react'
import { Award, CheckCircle2, FolderCheck, HelpCircle, PenLine, ScrollText } from 'lucide-react'
import { formatDateTime } from '@/lib/admin/format'
import type { AdminUserActivityItem, AdminUserActivityType } from '@/lib/admin/types'

const ICONS: Record<AdminUserActivityType, React.ElementType> = {
  lesson_completed: CheckCircle2,
  quiz_attempted: HelpCircle,
  badge_earned: Award,
  certificate_issued: ScrollText,
  reflection_created: PenLine,
  capstone_submitted: FolderCheck,
}

/** What someone did, newest first. */
export function UserActivityTimeline({ items }: { items: AdminUserActivityItem[] }) {
  if (items.length === 0) {
    return <p className="text-xs text-admin-fg-muted">Nothing yet. Lessons, quizzes, badges and certificates appear here.</p>
  }

  return (
    <ol className="relative space-y-4 before:absolute before:inset-y-2 before:left-3 before:w-px before:bg-admin-border">
      {items.map((item) => {
        const Icon = ICONS[item.type]
        return (
          <li key={item.id} className="relative flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-admin-border bg-admin-surface">
              <Icon aria-hidden="true" className="size-3.5 text-admin-fg-muted" />
            </span>
            <div className="min-w-0 flex-1 text-xs sm:flex sm:justify-between sm:gap-4">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-medium text-admin-fg">{item.label}</p>
                <p className="text-admin-fg-muted">{item.detail}</p>
              </div>
              <time dateTime={item.timestamp} className="shrink-0 tabular-nums text-admin-fg-subtle">
                {formatDateTime(item.timestamp)}
              </time>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
