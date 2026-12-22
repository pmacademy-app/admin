import React from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import {
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  Flame,
  Globe,
  GraduationCap,
  Medal,
  Trophy,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { BADGE_CATEGORIES } from '@/config/badges'
import type { AdminBadgeOverview } from '@/lib/admin/achievements-aggregation'
import { pluralize } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

/** The badge config names its icons as text. */
const BADGE_ICONS: Record<string, LucideIcon> = {
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  Flame,
  Globe,
  GraduationCap,
  Medal,
  Trophy,
  Zap,
}

export const badgeCategoryLabel = (id: string) => BADGE_CATEGORIES.find((category) => category.id === id)?.label ?? id

export function AdminBadgeCard({ badge, onSelect }: { badge: AdminBadgeOverview; onSelect: () => void }) {
  const Icon = BADGE_ICONS[badge.icon] ?? Award
  const isEarned = badge.awardCount > 0

  return (
    <ButtonPrimitive
      onClick={onSelect}
      className="flex h-full w-full cursor-pointer flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-4 text-left shadow-card transition-colors hover:border-admin-border-strong hover:bg-admin-surface-raised"
    >
      <span className="flex w-full items-center gap-2.5">
        <Icon
          aria-hidden="true"
          className={cn('size-5 shrink-0', isEarned ? 'text-admin-accent' : 'text-admin-fg-subtle')}
        />
        <span className="min-w-0 flex-1 text-sm font-semibold text-admin-fg">{badge.name}</span>
      </span>
      <span className="text-xs leading-relaxed text-admin-fg-muted">{badge.criteriaText}</span>
      <span className="mt-auto flex w-full items-center justify-between gap-2 border-t border-admin-border pt-3 text-xs text-admin-fg-muted">
        <span className={cn('tabular-nums', isEarned && 'font-semibold text-admin-fg')}>
          {isEarned ? pluralize(badge.awardCount, 'person', 'people') : 'Nobody yet'}
        </span>
        <span>{badgeCategoryLabel(badge.category)}</span>
      </span>
    </ButtonPrimitive>
  )
}
