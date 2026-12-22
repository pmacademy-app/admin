'use client'

import React from 'react'
import { ADMIN_DEDUPE_INTERVAL_MS } from '@/components/admin/shell/admin-swr-config'
import { AdminAuditEntryDrawer } from '@/components/admin/system/AdminAuditEntryDrawer'
import { FilterSearch, SystemFilterBar } from '@/components/admin/system/SystemFilterBar'
import { SystemTabIntro } from '@/components/admin/system/SystemTabIntro'
import { readAuditDetails } from '@/components/admin/system/audit-changes'
import { auditTargetLabel } from '@/components/admin/system/audit-target'
import { usePreviousWhileLoading, useUrlFilters } from '@/components/admin/system/use-system-list'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminDatePicker } from '@/components/admin/ui/AdminDatePicker'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import type { AdminAuditEntry } from '@/lib/admin/types'
import type { AdminSystemAuditLogResponse } from '@/lib/api/contracts/admin'
import { EMPTY_VALUE, formatDateTime } from '@/lib/admin/format'
import { useApiQuery } from '@/lib/api/hooks'

const PAGE_SIZE = 25
const FILTERS = ['action', 'admin', 'target', 'from', 'to'] as const
const LOAD_FAILED = 'The audit log could not be loaded.'

/** The first change in one line, enough to scan the list. The drawer has them all. */
function ChangeSummary({ entry }: { entry: AdminAuditEntry }) {
  const { changes } = readAuditDetails(entry.details)
  if (changes.length === 0) return EMPTY_VALUE
  const [{ field, before, after }] = changes
  return (
    <p className="line-clamp-2 max-w-sm font-normal text-admin-fg-muted [overflow-wrap:anywhere]">
      <span className="font-medium text-admin-fg">{field}</span>: {before} to {after}
      {changes.length > 1 && ` and ${changes.length - 1} more`}
    </p>
  )
}

const COLUMNS: Column<AdminAuditEntry>[] = [
  { header: 'Action', cell: (entry) => <p className="font-medium text-admin-fg md:min-w-44">{entry.label}</p> },
  { header: 'Change', cell: (entry) => <ChangeSummary entry={entry} /> },
  {
    header: 'Target',
    cell: (entry) => (
      <>
        <p className="text-admin-fg">{auditTargetLabel(entry.targetResource)}</p>
        {entry.targetId && (
          <p className="max-w-52 truncate font-mono font-normal text-admin-fg-subtle">{entry.targetId}</p>
        )}
      </>
    ),
  },
  { header: 'Who', className: '[overflow-wrap:anywhere]', cell: (entry) => entry.adminEmail },
  {
    header: 'When',
    className: 'whitespace-nowrap tabular-nums',
    cell: (entry) => formatDateTime(entry.createdAt),
  },
]

/** What admins did in the console, newest first. */
export function AdminSystemAuditView() {
  const url = useUrlFilters()
  const [opened, setOpened] = React.useState<AdminAuditEntry | null>(null)

  const filters = new URLSearchParams({ page: String(url.page), pageSize: String(PAGE_SIZE) })
  for (const name of FILTERS) if (url.get(name)) filters.set(name, url.get(name))

  const query = useApiQuery<AdminSystemAuditLogResponse>(`/api/admin/system/audit?${filters}`, {
    dedupingInterval: ADMIN_DEDUPE_INTERVAL_MS,
  })
  const list = usePreviousWhileLoading(query)

  // An old link can ask for a page the list no longer has. The last one is what there is to show.
  const lastPage = list && !list.failed && list.entries.length === 0 && url.page > list.totalPages ? list.totalPages : null
  React.useEffect(() => {
    if (lastPage !== null) url.correctPage(lastPage)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `url` is a new object on every render
  }, [lastPage])

  const filtered = FILTERS.some((name) => url.get(name))
  const clearFilters = () => url.setFilter(Object.fromEntries(FILTERS.map((name) => [name, null])))

  return (
    <div className="space-y-5">
      <SystemTabIntro title="Audit log">
        What admins did in this console, newest first. Dates are India time. Nothing here can be changed or deleted.
      </SystemTabIntro>

      <SystemFilterBar onClear={filtered ? clearFilters : undefined}>
        <FilterSearch
          label="Action"
          value={url.get('action')}
          onChange={(action) => url.setSearch({ action })}
          placeholder="Changed settings"
          className="max-md:col-span-2 md:w-48"
        />
        <FilterSearch
          label="Admin"
          value={url.get('admin')}
          onChange={(admin) => url.setSearch({ admin })}
          placeholder="Email"
          className="max-md:col-span-2 md:w-48"
        />
        <FilterSearch
          label="Target"
          value={url.get('target')}
          onChange={(target) => url.setSearch({ target })}
          placeholder="Type or ID"
          className="max-md:col-span-2 md:w-48"
        />
        <AdminField label="From" className="md:w-40">
          <AdminDatePicker
            value={url.get('from')}
            max={url.get('to') || undefined}
            onValueChange={(from) => url.setFilter({ from })}
          />
        </AdminField>
        <AdminField label="To" className="md:w-40">
          <AdminDatePicker
            value={url.get('to')}
            min={url.get('from') || undefined}
            onValueChange={(to) => url.setFilter({ to })}
          />
        </AdminField>
      </SystemFilterBar>

      <AdminDataTable
        label="Audit log"
        columns={COLUMNS}
        data={list?.failed ? [] : (list?.entries ?? [])}
        keyExtractor={(entry) => entry.id}
        loading={query.isLoading || lastPage !== null}
        error={query.error ? query.error.message : list?.failed ? LOAD_FAILED : null}
        onRetry={() => void query.mutate()}
        onRowClick={setOpened}
        rowAriaLabel={(entry) => `Open details: ${entry.label}, ${formatDateTime(entry.createdAt)}`}
        emptyTitle={filtered ? 'No actions match' : 'No actions recorded yet'}
        emptyDescription={
          filtered ? 'Try another filter, or clear them all.' : 'Changes made in this console are listed here.'
        }
        emptyAction={filtered ? <AdminButton onClick={clearFilters}>Clear filters</AdminButton> : undefined}
      />

      {list && !list.failed && list.total > 0 && (
        <AdminPagination
          currentPage={list.page}
          totalPages={list.totalPages}
          onPageChange={url.setPage}
          pageSize={list.pageSize}
          totalItems={list.total}
          busy={query.isLoading}
        />
      )}

      <AdminAuditEntryDrawer entry={opened} onClose={() => setOpened(null)} />
    </div>
  )
}
