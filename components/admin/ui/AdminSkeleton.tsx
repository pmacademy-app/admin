import React from 'react'
import { cn } from '@/lib/utils'

/**
 * Placeholders for pages that are loading. Each piece has the size of the part it stands in
 * for, so the page does not move when the content arrives. Compose them inside
 * `AdminPageSkeleton`; only that wrapper speaks to screen readers.
 */

const repeat = (count: number, render: (index: number) => React.ReactNode) =>
  Array.from({ length: count }, (_, index) => render(index))

/** One grey bar. Size it with classes: `h-4 w-32`. */
export function AdminSkeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-md bg-admin-border/80', className)} />
}

function SkeletonCard({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className={cn('rounded-xl border border-admin-border bg-admin-surface p-4 shadow-card sm:p-5', className)}
    >
      {children}
    </div>
  )
}

/** Wraps a whole loading page and says what is loading. */
export function AdminPageSkeleton({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading {label}…</span>
      {children}
    </div>
  )
}

export function AdminPageHeaderSkeleton({ actions = false }: { actions?: boolean }) {
  return (
    <div className="flex flex-col justify-between gap-4 border-b border-admin-border pb-5 md:flex-row md:items-center">
      <div className="space-y-2">
        <AdminSkeleton className="h-8 w-48" />
        <AdminSkeleton className="h-4 w-72 max-w-full" />
      </div>
      {actions && <AdminSkeleton className="h-9 w-32" />}
    </div>
  )
}

export function AdminTabsSkeleton({ tabs = 5 }: { tabs?: number }) {
  return (
    <div className="flex h-11 items-center gap-7 overflow-hidden border-b border-admin-border px-3">
      {repeat(tabs, (index) => (
        <AdminSkeleton key={index} className="h-4 w-20 shrink-0" />
      ))}
    </div>
  )
}

/** A row of KPI cards. Give `className` the page's own grid columns when it is not four. */
export function AdminKpiRowSkeleton({ cards = 4, className }: { cards?: number; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4', className)}>
      {repeat(cards, (index) => (
        <SkeletonCard key={index}>
          <AdminSkeleton className="h-4 w-20" />
          <AdminSkeleton className="mt-3 h-7 w-16" />
          <AdminSkeleton className="mt-2 h-4 w-24 max-w-full" />
        </SkeletonCard>
      ))}
    </div>
  )
}

/** Search field and filters above a table. */
export function AdminToolbarSkeleton({ filters = 2 }: { filters?: number }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <AdminSkeleton className="h-9 w-full sm:w-72" />
      {repeat(filters, (index) => (
        <AdminSkeleton key={index} className="h-9 w-32" />
      ))}
    </div>
  )
}

/** Rows of a table, or cards on phones, the way AdminDataTable renders them. */
export function AdminTableRowsSkeleton({
  columns = 5,
  rows = 8,
  className,
}: {
  columns?: number
  rows?: number
  className?: string
}) {
  return (
    <div className={className} aria-busy="true">
      <div className="space-y-3 md:hidden">
        {repeat(Math.min(rows, 5), (index) => (
          <SkeletonCard key={index}>
            <AdminSkeleton className="h-5 w-40" />
            <AdminSkeleton className="mt-4 h-4 w-full" />
            <AdminSkeleton className="mt-2 h-4 w-2/3" />
          </SkeletonCard>
        ))}
      </div>
      <SkeletonCard className="hidden overflow-hidden p-0 sm:p-0 md:block">
        <div className="h-10 border-b border-admin-border bg-admin-surface-raised" />
        <div className="divide-y divide-admin-border">
          {repeat(rows, (row) => (
            <div key={row} className="flex h-14 items-center gap-6 px-5">
              {repeat(columns, (column) => (
                <AdminSkeleton key={column} className={cn('h-4 flex-1', column === 0 && 'flex-2')} />
              ))}
            </div>
          ))}
        </div>
      </SkeletonCard>
    </div>
  )
}

/** A titled card with lines of text or, with `chart`, one large block. */
export function AdminSectionSkeleton({
  rows = 4,
  chart = false,
  className,
}: {
  rows?: number
  chart?: boolean
  className?: string
}) {
  return (
    <SkeletonCard className={className}>
      <AdminSkeleton className="h-5 w-40" />
      <div className="mt-3.5 space-y-4 border-t border-admin-border pt-4">
        {chart ? (
          <AdminSkeleton className="h-64" />
        ) : (
          repeat(rows, (index) => (
            <div key={index} className="flex items-center justify-between gap-6">
              <AdminSkeleton className="h-4 w-1/2" />
              <AdminSkeleton className="h-4 w-16" />
            </div>
          ))
        )}
      </div>
    </SkeletonCard>
  )
}

/** A grid of cards such as badges or modules. Give `className` the page's own columns. */
export function AdminCardsSkeleton({ cards = 6, className }: { cards?: number; className?: string }) {
  return (
    <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3', className)}>
      {repeat(cards, (index) => (
        <SkeletonCard key={index}>
          <div className="flex items-center gap-3">
            <AdminSkeleton className="size-10 shrink-0 rounded-lg" />
            <AdminSkeleton className="h-5 w-32" />
          </div>
          <AdminSkeleton className="mt-4 h-4 w-full" />
          <AdminSkeleton className="mt-2 h-4 w-2/3" />
        </SkeletonCard>
      ))}
    </div>
  )
}

/** Settings rows: label and hint on the left, control on the right. */
export function AdminFormSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <SkeletonCard>
      <AdminSkeleton className="h-5 w-40" />
      <div className="mt-3.5 divide-y divide-admin-border border-t border-admin-border">
        {repeat(rows, (index) => (
          <div key={index} className="flex items-center justify-between gap-6 py-4">
            <div className="flex-1 space-y-2">
              <AdminSkeleton className="h-4 w-40" />
              <AdminSkeleton className="h-3 w-64 max-w-full" />
            </div>
            <AdminSkeleton className="h-9 w-24" />
          </div>
        ))}
      </div>
    </SkeletonCard>
  )
}
