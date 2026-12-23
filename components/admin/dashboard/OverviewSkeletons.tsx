import React from 'react'
import { cn } from '@/lib/utils'

/**
 * Suspense fallbacks for the streamed overview blocks.
 *
 * Each skeleton matches the footprint of the block it stands in for, so the page does
 * not shift when a block resolves. They are static placeholders: the pulse is limited
 * to `motion-safe` and the admin reduced-motion rule turns it off entirely.
 */
function SkeletonCard({ className, label }: { className: string; label?: string }) {
  return (
    <div
      {...(label ? { role: 'status', 'aria-label': `Loading ${label}` } : { 'aria-hidden': true })}
      className={cn(
        'w-full rounded-xl border border-admin-border bg-admin-surface motion-safe:animate-pulse',
        className
      )}
    />
  )
}

export function OverviewAttentionSkeleton() {
  return <SkeletonCard className="h-[12.5rem]" label="attention items" />
}

export function OverviewKpisSkeleton() {
  return (
    <div role="status" aria-label="Loading key metrics" className="space-y-3">
      <div className="h-5" />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <SkeletonCard key={index} className="h-[7.75rem]" />
        ))}
      </div>
    </div>
  )
}

/** One KPI card, for a card that streams in after the rest of the grid. */
export function OverviewKpiCardSkeleton({ label }: { label: string }) {
  return <SkeletonCard className="h-[7.75rem]" label={label} />
}

export function OverviewChartsSkeleton() {
  return (
    <div role="status" aria-label="Loading activity charts" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <SkeletonCard className="h-[25rem]" />
      <SkeletonCard className="h-[25rem]" />
    </div>
  )
}

export function OverviewFunnelSkeleton() {
  return <SkeletonCard className="h-[21rem]" label="learning funnel" />
}

export function OverviewRecentActivitySkeleton() {
  return <SkeletonCard className="h-[30rem]" label="recent activity" />
}

export function OverviewSystemSnapshotSkeleton() {
  return <SkeletonCard className="h-[24.5rem]" label="system status" />
}
