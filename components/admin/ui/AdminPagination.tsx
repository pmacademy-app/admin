import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatNumber } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

/** The pages worth a button: first, last, and the ones around the current page. */
function visiblePages(current: number, total: number): Array<number | 'gap-start' | 'gap-end'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  const pages: Array<number | 'gap-start' | 'gap-end'> = [1]
  if (start > 2) pages.push('gap-start')
  for (let page = start; page <= end; page++) pages.push(page)
  if (end < total - 1) pages.push('gap-end')
  pages.push(total)
  return pages
}

const buttonClass =
  'inline-flex h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-semibold tabular-nums transition-colors disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:min-w-8'
const idleClass = 'text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg'

export interface AdminPaginationProps {
  /** Counted from 1. */
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
  /** With `totalItems`, shows which rows these are: "26–50 of 1,301". */
  pageSize?: number
  totalItems?: number
  /** A page is loading: the buttons wait for it. */
  busy?: boolean
  className?: string
}

/** Previous, next and page numbers under a table. Phones get "Page 2 of 53" instead of numbers. */
export function AdminPagination({
  currentPage,
  totalPages,
  onPageChange,
  pageSize,
  totalItems,
  busy = false,
  className,
}: AdminPaginationProps) {
  const lastPage = Math.max(1, totalPages)

  return (
    <div className={cn('flex flex-col items-center gap-3 sm:flex-row sm:justify-between', className)}>
      {pageSize && totalItems ? (
        <p className="text-xs tabular-nums text-admin-fg-muted">
          {formatNumber((currentPage - 1) * pageSize + 1)}–
          {formatNumber(Math.min(currentPage * pageSize, totalItems))} of {formatNumber(totalItems)}
        </p>
      ) : (
        <span />
      )}

      <nav aria-label="Pagination" aria-busy={busy || undefined} className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={busy || currentPage <= 1}
          aria-label="Previous page"
          className={cn(buttonClass, idleClass)}
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>

        <span className="px-2 text-xs tabular-nums text-admin-fg-muted sm:hidden">
          Page {formatNumber(currentPage)} of {formatNumber(lastPage)}
        </span>
        {visiblePages(currentPage, lastPage).map((page) =>
          typeof page === 'string' ? (
            <span key={page} aria-hidden="true" className="px-1 text-xs text-admin-fg-subtle max-sm:hidden">
              …
            </span>
          ) : (
            <button
              key={page}
              type="button"
              onClick={() => onPageChange(page)}
              disabled={busy}
              aria-label={`Page ${page}`}
              aria-current={page === currentPage ? 'page' : undefined}
              className={cn(
                buttonClass,
                'max-sm:hidden',
                page === currentPage ? 'bg-admin-accent text-admin-accent-fg' : idleClass
              )}
            >
              {formatNumber(page)}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={busy || currentPage >= lastPage}
          aria-label="Next page"
          className={cn(buttonClass, idleClass)}
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </nav>
    </div>
  )
}
