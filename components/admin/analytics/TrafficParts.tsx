'use client'

import React, { useState } from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { usePathname, useSearchParams } from 'next/navigation'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { GROUPS, defaultGroup, daysBetween, type Group } from '@/lib/admin/traffic'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 25

/** `?group=` in the address. It only regroups what is loaded, so the server is not asked again. */
export function useGroup(from: string, to: string): [Group, (group: Group) => void] {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const asked = GROUPS.find((group) => group === searchParams.get('group'))
  const [chosen, setChosen] = useState<Group | undefined>(asked)
  const group = chosen ?? defaultGroup(daysBetween(from, to))
  return [
    group,
    (next) => {
      setChosen(next)
      const params = new URLSearchParams(searchParams.toString())
      params.set('group', next)
      window.history.replaceState(null, '', `${pathname}?${params}`)
    },
  ]
}

export function GroupSwitch({ value, onChange }: { value: Group; onChange: (group: Group) => void }) {
  return (
    <div
      role="group"
      aria-label="Group by"
      className="flex items-center gap-0.5 rounded-lg border border-admin-border-strong bg-admin-surface p-0.5 max-sm:w-full"
    >
      {GROUPS.map((group) => (
        <ButtonPrimitive
          key={group}
          type="button"
          aria-pressed={value === group}
          onClick={() => onChange(group)}
          className={cn(
            'h-7 cursor-pointer rounded-md px-3 text-xs font-semibold capitalize transition-colors max-sm:h-9 max-sm:flex-1',
            value === group
              ? 'bg-admin-accent text-admin-accent-fg'
              : 'text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg'
          )}
        >
          {group}
        </ButtonPrimitive>
      ))}
    </div>
  )
}

export function numberColumn<T>(header: string, cell: (row: T) => string): Column<T> {
  return { header, headerClassName: 'text-right', className: 'text-right tabular-nums', cell }
}

export const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : '-')

export const nameColumn = <T,>(header: string, cell: (row: T) => string): Column<T> => ({
  header,
  cell: (row) => <span className="break-all font-medium text-admin-fg">{cell(row)}</span>,
})

/**
 * The console's table with its pager, for lists that are already in the browser.
 * A new `resetKey` (the search and filters) goes back to the first page.
 */
export function PagedTable<T>({ resetKey, ...props }: React.ComponentProps<typeof AdminDataTable<T>> & { resetKey?: string }) {
  const [page, setPage] = useState(1)
  const [seenKey, setSeenKey] = useState(resetKey)
  if (resetKey !== seenKey) {
    setSeenKey(resetKey)
    setPage(1)
  }
  const pages = Math.max(1, Math.ceil(props.data.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  return (
    <div className="space-y-3">
      <AdminDataTable {...props} data={props.data.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)} />
      {pages > 1 && (
        <AdminPagination
          currentPage={current}
          totalPages={pages}
          pageSize={PAGE_SIZE}
          totalItems={props.data.length}
          onPageChange={setPage}
        />
      )}
    </div>
  )
}
