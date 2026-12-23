import React from 'react'
import { Target } from 'lucide-react'
import { loadNorthStar, type NorthStarSummary } from '@/lib/admin/north-star-service'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { cn } from '@/lib/utils'
import { formatDateKey, formatNumber } from '@/lib/admin/format'

/** "8 more than the same days last week (+66.7%)" */
function describeChange({ delta, trendPct }: Pick<NorthStarSummary, 'delta' | 'trendPct'>): string {
  if (delta === 0) return 'No change from the same days last week'
  const percent = trendPct === null ? '' : ` (${trendPct > 0 ? '+' : ''}${trendPct}%)`
  return `${formatNumber(Math.abs(delta))} ${delta > 0 ? 'more' : 'fewer'} than the same days last week${percent}`
}

function Figure({ value, label, lead = false }: { value: number; label: string; lead?: boolean }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-admin-fg-muted">{label}</dt>
      <dd className={cn('font-semibold leading-tight tracking-tight tabular-nums', lead ? 'text-4xl text-admin-fg' : 'text-2xl text-admin-fg-muted')}>
        {formatNumber(value)}
      </dd>
    </div>
  )
}

/** Presentational half of the tile, so it can render from any summary. */
export function NorthStarTileView({ summary, failed }: { summary: NorthStarSummary; failed: boolean }) {
  return (
    <AdminSection
      title="North star: learners who showed mastery this week"
      description="They scored 70 or more on a lesson or submitted a capstone. Weeks start on Monday, UTC."
      icon={Target}
    >
      {failed ? (
        <AdminErrorState title="This number could not be loaded" className="py-8" />
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <dl className="flex flex-wrap items-end gap-x-10 gap-y-4">
            <Figure lead value={summary.thisWeek} label={`This week so far, since ${formatDateKey(summary.thisWeekStart, 'short')}`} />
            <Figure
              value={summary.lastWeekToDate}
              label={`Same days last week, from ${formatDateKey(summary.lastWeekStart, 'short')}`}
            />
          </dl>
          <p
            className={cn(
              'text-sm font-medium',
              summary.delta > 0 && 'text-admin-success',
              summary.delta < 0 && 'text-admin-danger',
              summary.delta === 0 && 'text-admin-fg-muted'
            )}
          >
            {describeChange(summary)}
          </p>
        </div>
      )}
    </AdminSection>
  )
}

/** Overview tile for the north-star metric. Not range-scoped: always this week against last week. */
export async function OverviewNorthStarTile() {
  const { failed, ...summary } = await loadNorthStar()

  return <NorthStarTileView summary={summary} failed={failed} />
}

/** Suspense fallback with the tile's footprint, so the page does not shift when it resolves. */
export function OverviewNorthStarTileSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading north-star metric"
      className="h-[10.5rem] w-full rounded-xl border border-admin-border bg-admin-surface motion-safe:animate-pulse"
    />
  )
}
