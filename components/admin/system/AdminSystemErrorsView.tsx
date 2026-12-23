'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { ADMIN_DEDUPE_INTERVAL_MS } from '@/components/admin/shell/admin-swr-config'
import { AdminErrorDetailDrawer } from '@/components/admin/system/AdminErrorDetailDrawer'
import { FilterSearch, FilterSelect, SystemFilterBar } from '@/components/admin/system/SystemFilterBar'
import { SystemTabIntro } from '@/components/admin/system/SystemTabIntro'
import { ERROR_GROUP_COLUMNS, ErrorGroupMessage } from '@/components/admin/system/error-group-columns'
import { APP_OPTIONS, AREA_OPTIONS, SEVERITY_OPTIONS, STATUS_OPTIONS } from '@/components/admin/system/error-labels'
import { usePreviousWhileLoading, useUrlFilters } from '@/components/admin/system/use-system-list'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import type { AdminErrorGroup } from '@/lib/admin/types'
import type { AdminSystemErrorsResponse } from '@/lib/api/contracts/admin'
import { formatNumber } from '@/lib/admin/format'
import { useApiQuery } from '@/lib/api/hooks'

const PAGE_SIZE = 25
const FILTERS = ['status', 'severity', 'category', 'app', 'release', 'q', 'showIgnored'] as const
const LOAD_FAILED = 'The error log could not be loaded.'

const COLUMNS: Column<AdminErrorGroup>[] = [
  { header: 'Problem', cell: (group) => <ErrorGroupMessage group={group} /> },
  ...ERROR_GROUP_COLUMNS,
]

/** Every error group on record, for looking something up. */
export function AdminSystemErrorsView() {
  const router = useRouter()
  const url = useUrlFilters()
  const [opened, setOpened] = React.useState<AdminErrorGroup | null>(null)

  const filters = new URLSearchParams({ page: String(url.page), pageSize: String(PAGE_SIZE) })
  for (const name of FILTERS) if (url.get(name)) filters.set(name, url.get(name))

  const query = useApiQuery<AdminSystemErrorsResponse>(`/api/admin/system/errors?${filters}`, {
    dedupingInterval: ADMIN_DEDUPE_INTERVAL_MS,
  })
  const list = usePreviousWhileLoading(query)
  const showsIgnored = url.get('showIgnored') === 'true'
  const reload = () => void query.mutate()

  const filtered = FILTERS.some((name) => url.get(name))
  const clearFilters = () => url.setFilter(Object.fromEntries(FILTERS.map((name) => [name, null])))

  return (
    <div className="space-y-5">
      <SystemTabIntro title="Errors">
        The full log, for looking something up. It also holds warnings and errors that are already resolved, so it is
        longer than Alerts.
      </SystemTabIntro>

      <SystemFilterBar onClear={filtered ? clearFilters : undefined}>
        <FilterSearch
          label="Search"
          value={url.get('q')}
          onChange={(q) => url.setSearch({ q })}
          placeholder="Message or operation"
        />
        <FilterSelect
          label="Status"
          value={url.get('status')}
          onChange={(status) => url.setFilter({ status })}
          options={STATUS_OPTIONS}
        />
        <FilterSelect
          label="Severity"
          value={url.get('severity')}
          onChange={(severity) => url.setFilter({ severity })}
          options={SEVERITY_OPTIONS}
        />
        <FilterSelect
          label="Area"
          value={url.get('category')}
          onChange={(category) => url.setFilter({ category })}
          options={AREA_OPTIONS}
        />
        <FilterSelect
          label="App"
          value={url.get('app')}
          onChange={(app) => url.setFilter({ app })}
          options={APP_OPTIONS}
        />
        <FilterSearch
          label="Release"
          value={url.get('release')}
          onChange={(release) => url.setSearch({ release })}
          placeholder="Commit ID"
          className="max-md:col-span-2 md:w-44"
        />
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-admin-fg max-md:col-span-2 max-md:min-h-10">
          <input
            type="checkbox"
            checked={showsIgnored}
            onChange={(event) => url.setFilter({ showIgnored: event.target.checked })}
            className="size-4 accent-admin-accent"
          />
          Show ignored
          {!showsIgnored && list?.ignoredHidden ? (
            <span className="text-admin-fg-muted">({formatNumber(list.ignoredHidden)} hidden)</span>
          ) : null}
        </label>
      </SystemFilterBar>

      {list?.ignoreListUnavailable && (
        <AdminLoadWarning message="The ignore list could not be read, so ignored errors are shown too." onRetry={reload} />
      )}

      <AdminDataTable
        label="Errors"
        columns={COLUMNS}
        data={list?.failed ? [] : (list?.groups ?? [])}
        keyExtractor={(group) => group.fingerprint}
        loading={query.isLoading}
        error={query.error ? query.error.message : list?.failed ? LOAD_FAILED : null}
        onRetry={reload}
        onRowClick={setOpened}
        rowAriaLabel={(group) => `Open details: ${group.message}`}
        emptyTitle={filtered ? 'No errors match' : 'No errors recorded'}
        emptyDescription={
          filtered ? 'Try another filter, or clear them all.' : 'When something fails on either site, it is listed here.'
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

      <AdminErrorDetailDrawer
        group={opened}
        onClose={() => setOpened(null)}
        onChanged={() => {
          reload()
          router.refresh()
        }}
      />
    </div>
  )
}
