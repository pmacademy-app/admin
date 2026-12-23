import React from 'react'
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown } from 'lucide-react'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminTableRowsSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { AdminTableScroller } from '@/components/admin/ui/AdminTableScroller'
import { cn } from '@/lib/utils'

export interface Column<T> {
  header: string | React.ReactNode
  accessorKey?: keyof T | string
  cell?: (row: T) => React.ReactNode
  className?: string
  headerClassName?: string
  /** Renders the header as a sortable button. `sortKey` defaults to `accessorKey`. */
  sortable?: boolean
  sortKey?: string
  /** Leave this column out of the phone card view (e.g. a duplicate avatar column). */
  hideOnMobile?: boolean
  /**
   * The column holds row buttons (approve, reject, retry). On phones it renders as a
   * full-width action bar at the bottom of the card, with thumb-sized buttons.
   */
  isActions?: boolean
}

export interface TableSort {
  key: string
  dir: 'asc' | 'desc'
}

export interface AdminDataTableProps<T> {
  columns: Column<T>[]
  data: T[]
  keyExtractor: (item: T) => string
  /** Names the table for screen readers, e.g. "Learners". */
  label?: string
  emptyTitle?: string
  emptyDescription?: string
  /** A button for the empty state, e.g. "Clear filters". */
  emptyAction?: React.ReactNode
  /** Rows are being fetched. Shows placeholders, or dims the rows already on screen. */
  loading?: boolean
  /** The fetch failed. Replaces an empty table; rows already on screen stay under a warning. */
  error?: string | null
  /** Retry for `error`. Defaults to reloading the current page's data. */
  onRetry?: () => void
  className?: string
  /** Active sort state (renders indicators on matching sortable headers). */
  sort?: TableSort | null
  onSortChange?: (sort: TableSort) => void
  /** Opens a row: click anywhere on it, or Enter or Space while the row has focus. */
  onRowClick?: (row: T) => void
  /** Accessible label for each clickable row (defaults to "Open details"). */
  rowAriaLabel?: (row: T) => string
  /** Optional per-row action cell rendered after the last column. */
  rowActions?: (row: T) => React.ReactNode
}

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="button"], [role="switch"]'

/**
 * Whether a click on a row was meant for something inside it. Also true for a click in a dialog
 * that a cell opened: React passes those up to the row although they happened outside it.
 */
function isForControlInside(event: React.MouseEvent<HTMLElement>): boolean {
  const target = event.target as Element
  if (!event.currentTarget.contains(target)) return true
  const control = target.closest(INTERACTIVE)
  return control !== null && event.currentTarget.contains(control)
}

function cellValue<T>(col: Column<T>, item: T): React.ReactNode {
  if (col.cell) return col.cell(item)
  if (col.accessorKey) {
    return (item as unknown as Record<string, unknown>)[col.accessorKey as string] as React.ReactNode
  }
  return null
}

const isEmpty = (node: React.ReactNode) => node === null || node === undefined || node === false || node === ''

const sortKeyOf = <T,>(col: Column<T>) => col.sortKey || String(col.accessorKey || col.header)

interface SortProps {
  sort?: TableSort | null
  onSortChange: (sort: TableSort) => void
}

function SortableHeader<T>({ col, sort, onSortChange }: SortProps & { col: Column<T> }) {
  const key = sortKeyOf(col)
  const dir = sort?.key === key ? sort.dir : null
  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ChevronsUpDown

  return (
    <th
      scope="col"
      className={cn('px-3 py-2 first:pl-5 last:pr-5', col.headerClassName)}
      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
    >
      <button
        type="button"
        onClick={() => onSortChange({ key, dir: dir === 'asc' ? 'desc' : 'asc' })}
        className="-mx-1.5 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-left font-medium transition-colors hover:text-admin-fg"
      >
        {col.header}
        <Icon aria-hidden="true" className={cn('size-3 shrink-0', dir ? 'text-admin-accent' : 'opacity-60')} />
      </button>
    </th>
  )
}

/** Phones have no header row to press, so sorting moves into a select above the cards. */
function PhoneSort<T>({ columns, sort, onSortChange }: SortProps & { columns: Column<T>[] }) {
  const id = React.useId()
  return (
    <div className="flex items-center gap-2 text-xs text-admin-fg-muted">
      <label htmlFor={id} className="shrink-0">
        Sort by
      </label>
      <AdminSelect
        id={id}
        value={sort ? `${sort.key}:${sort.dir}` : ''}
        onChange={(event) => {
          const [key, dir] = event.target.value.split(':')
          if (key) onSortChange({ key, dir: dir === 'desc' ? 'desc' : 'asc' })
        }}
        className="flex-1"
      >
        {!sort && <option value="">Default</option>}
        {columns.map((col) => {
          const key = sortKeyOf(col)
          const name = typeof col.header === 'string' ? col.header : key
          return (
            <React.Fragment key={key}>
              <option value={`${key}:asc`}>{name}, ascending</option>
              <option value={`${key}:desc`}>{name}, descending</option>
            </React.Fragment>
          )
        })}
      </AdminSelect>
    </div>
  )
}

/**
 * The console's table: sortable headers, rows that open, per-row actions, and its own loading,
 * empty and error states. Column `cell` callbacks and `keyExtractor` come from the caller, and
 * so do search and paging.
 *
 * Below md the same rows render as tappable cards: the first column is the card title and the
 * rest become label and value pairs, so nothing needs sideways scrolling.
 */
export function AdminDataTable<T>({
  columns,
  data,
  keyExtractor,
  label,
  emptyTitle = 'Nothing here yet',
  emptyDescription = 'Nothing matches the current filters.',
  emptyAction,
  loading = false,
  error = null,
  onRetry,
  className,
  sort,
  onSortChange,
  onRowClick,
  rowAriaLabel,
  rowActions,
}: AdminDataTableProps<T>) {
  if (data.length === 0) {
    if (error) return <AdminErrorState title={error} onRetry={onRetry} className={className} />
    if (loading) return <AdminTableRowsSkeleton columns={columns.length} className={className} />
    return (
      <AdminEmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
        className={className}
      />
    )
  }

  const sortableCols = columns.filter((c) => c.sortable)
  const [titleCol, ...restCols] = columns
  const mobileCols = restCols.filter((c) => !c.hideOnMobile && !c.isActions)
  const actionCols = restCols.filter((c) => !c.hideOnMobile && c.isActions)

  const openLabel = (item: T) => rowAriaLabel?.(item) ?? 'Open details'
  const openOnClick = (item: T) =>
    onRowClick &&
    ((event: React.MouseEvent<HTMLElement>) => {
      if (!isForControlInside(event)) onRowClick(item)
    })
  const openOnKey = (item: T) =>
    onRowClick &&
    ((event: React.KeyboardEvent<HTMLElement>) => {
      // Keys pressed in a button, link or field inside the row belong to it.
      if (event.target !== event.currentTarget) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      onRowClick(item)
    })

  return (
    <div
      className={cn('space-y-3 transition-opacity', loading && 'opacity-60', className)}
      aria-busy={loading || undefined}
    >
      {error && <AdminLoadWarning message={error} onRetry={onRetry} />}

      {/* Phone: card list */}
      <div className="space-y-3 md:hidden">
        {onSortChange && sortableCols.length > 0 && data.length > 1 && (
          <PhoneSort columns={sortableCols} sort={sort} onSortChange={onSortChange} />
        )}

        <ul aria-label={label} className="space-y-3">
          {data.map((item) => (
            <li
              key={keyExtractor(item)}
              onClick={openOnClick(item)}
              className={cn(
                'rounded-xl border border-admin-border bg-admin-surface p-4 text-xs text-admin-fg-muted shadow-card',
                onRowClick && 'cursor-pointer transition-colors active:bg-admin-surface-raised'
              )}
            >
              {titleCol && (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-sm text-admin-fg">{cellValue(titleCol, item)}</div>
                  {onRowClick && (
                    <button
                      type="button"
                      aria-label={openLabel(item)}
                      onClick={() => onRowClick(item)}
                      className="-mr-3 -mt-2.5 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-admin-fg-subtle"
                    >
                      <ChevronRight className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              {mobileCols.length > 0 && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-admin-border pt-3">
                  {mobileCols.map((col, idx) => {
                    const value = cellValue(col, item)
                    if (isEmpty(value)) return null
                    return (
                      <div key={idx} className="min-w-0">
                        <dt className="font-medium text-admin-fg-subtle">{col.header}</dt>
                        <dd className="mt-0.5 min-w-0 break-words font-medium text-admin-fg">{value}</dd>
                      </div>
                    )
                  })}
                </dl>
              )}
              {(rowActions || actionCols.length > 0) && (
                <div className="empty:hidden mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-admin-border pt-3 [&_a]:min-h-10 [&_button]:min-h-10 [&_button]:px-3 [&_button]:text-xs">
                  {actionCols.map((col, idx) => (
                    <React.Fragment key={idx}>{cellValue(col, item)}</React.Fragment>
                  ))}
                  {rowActions?.(item)}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Tablet and desktop: table. `overflow-clip` rounds the corners without trapping the
          sticky header the way `overflow-hidden` would. */}
      <div className="hidden overflow-clip rounded-xl border border-admin-border bg-admin-surface shadow-card md:block">
        <AdminTableScroller label={label ?? 'Table'}>
          <table aria-label={label} className="w-full min-w-[640px] text-left text-xs text-admin-fg-muted">
            <thead className="sticky top-(--admin-header-height) z-10 bg-admin-surface-raised shadow-[inset_0_-1px_0_var(--admin-border)]">
              <tr>
                {columns.map((col, idx) =>
                  col.sortable && onSortChange ? (
                    <SortableHeader key={idx} col={col} sort={sort} onSortChange={onSortChange} />
                  ) : (
                    <th key={idx} scope="col" className={cn('px-3 py-3 font-medium first:pl-5 last:pr-5', col.headerClassName)}>
                      {col.header}
                    </th>
                  )
                )}
                {rowActions && (
                  <th scope="col" className="px-3 py-3 text-right font-medium last:pr-5">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-admin-border font-medium">
              {data.map((item) => (
                <tr
                  key={keyExtractor(item)}
                  onClick={openOnClick(item)}
                  onKeyDown={openOnKey(item)}
                  tabIndex={onRowClick ? 0 : undefined}
                  aria-label={onRowClick ? openLabel(item) : undefined}
                  className={cn(
                    'transition-colors',
                    onRowClick && 'focus-inset cursor-pointer hover:bg-admin-bg'
                  )}
                >
                  {columns.map((col, idx) => (
                    <td key={idx} className={cn('px-3 py-3.5 first:pl-5 last:pr-5', col.className)}>
                      {cellValue(col, item)}
                    </td>
                  ))}
                  {rowActions && <td className="px-3 py-3.5 text-right last:pr-5">{rowActions(item)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </AdminTableScroller>
      </div>
    </div>
  )
}
