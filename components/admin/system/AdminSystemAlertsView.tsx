'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { Archive } from 'lucide-react'
import { ADMIN_ALERTS_SWR_CONFIG } from '@/components/admin/shell/admin-swr-config'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminErrorDetailDrawer } from '@/components/admin/system/AdminErrorDetailDrawer'
import { AlertSelectionBar, SelectAlertCheckbox } from '@/components/admin/system/AlertSelectionBar'
import { ResolveOldAlertsDialog } from '@/components/admin/system/ResolveOldAlertsDialog'
import { FilterSearch, FilterSelect, SystemFilterBar } from '@/components/admin/system/SystemFilterBar'
import { SystemTabIntro } from '@/components/admin/system/SystemTabIntro'
import { ALERTS_URL, onlyNeedsAttention, withStatus } from '@/components/admin/system/alert-groups'
import { ERROR_GROUP_COLUMNS, ErrorGroupMessage } from '@/components/admin/system/error-group-columns'
import { APP_OPTIONS, AREA_OPTIONS, SEVERITY_OPTIONS } from '@/components/admin/system/error-labels'
import { usePreviousWhileLoading, useUrlFilters } from '@/components/admin/system/use-system-list'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import type { AdminAlertSummary, AdminErrorGroup } from '@/lib/admin/types'
import type { AdminErrorStatusChangeResponse, AdminSystemAlertsResponse } from '@/lib/api/contracts/admin'
import { formatNumber, pluralize } from '@/lib/admin/format'
import { apiPatch, ApiRequestError } from '@/lib/api/client'
import { useApiQuery } from '@/lib/api/hooks'

const PAGE_SIZE = 50
const FILTERS = ['severity', 'category', 'app', 'q'] as const

const VIEWS = ['attention', 'open', 'new', 'acknowledged', 'resolved', 'all'] as const
type View = (typeof VIEWS)[number]

const withCount = (label: string, count: number | undefined) =>
  count === undefined ? label : `${label} (${formatNumber(count)})`

const viewOptions = (summary: AdminAlertSummary | undefined): Array<{ value: View; label: string }> => [
  { value: 'attention', label: withCount('Needs attention', summary?.needsAttention) },
  { value: 'open', label: withCount('All open', summary?.open.total) },
  { value: 'new', label: withCount('New', summary?.new) },
  { value: 'acknowledged', label: withCount('Acknowledged', summary?.acknowledged) },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'All' },
]

/** Whether an alert with this status still belongs in the view. */
const staysIn = (view: View) => (status: AdminErrorGroup['status']) =>
  view === 'all' || view === status || (view === 'open' && status !== 'resolved')

const DONE_WORDS = { acknowledged: 'acknowledged', resolved: 'resolved' } as const

/** Error groups someone still has to act on, with the tools to clear many of them at once. */
export function AdminSystemAlertsView() {
  const router = useRouter()
  const { toast } = useAdminToast()
  const url = useUrlFilters()
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [opened, setOpened] = React.useState<AdminErrorGroup | null>(null)
  const [resolvingOld, setResolvingOld] = React.useState(false)
  const countRef = React.useRef<HTMLParagraphElement>(null)

  const view = VIEWS.find((known) => known === url.get('view')) ?? 'attention'
  const isAttention = view === 'attention'
  const filters = new URLSearchParams({ status: isAttention ? 'new' : view })
  for (const name of FILTERS) if (url.get(name)) filters.set(name, url.get(name))
  if (!isAttention) {
    filters.set('page', String(url.page))
    filters.set('pageSize', String(PAGE_SIZE))
  }

  const query = useApiQuery<AdminSystemAlertsResponse>(`${ALERTS_URL}?${filters}`, {
    ...ADMIN_ALERTS_SWR_CONFIG,
    use: isAttention ? [onlyNeedsAttention] : [],
  })
  const list = usePreviousWhileLoading(query)
  const summary = list?.summary

  // The attention view arrives whole, so its pages are cut here.
  const total = isAttention ? (list?.groups.length ?? 0) : (list?.total ?? 0)
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(url.page, totalPages)
  const rows = isAttention ? (list?.groups ?? []).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : (list?.groups ?? [])

  // Only what is on screen can be acted on, never a row that left the list.
  const selectable = rows.filter((group) => group.status !== 'resolved')
  const chosen = selectable.filter((group) => selected.has(group.fingerprint))
  const allChosen = chosen.length === selectable.length

  const toggle = (group: AdminErrorGroup) => {
    const next = new Set(selected)
    if (!next.delete(group.fingerprint)) next.add(group.fingerprint)
    setSelected(next)
  }
  const toggleAll = () =>
    setSelected(allChosen ? new Set() : new Set(selectable.map((group) => group.fingerprint)))

  const change = async (groups: AdminErrorGroup[], status: 'acknowledged' | 'resolved') => {
    const fingerprints = groups.map((group) => group.fingerprint)
    const request = apiPatch<AdminErrorStatusChangeResponse>(ALERTS_URL, { fingerprints, status }).then((result) => {
      if (!result.ok) throw new ApiRequestError(result.error)
      return result.data
    })
    // The rows a keyboard user stood on may leave the list.
    countRef.current?.focus()
    try {
      await query.mutate(request as Promise<never>, {
        optimisticData: (current, displayed) =>
          withStatus((displayed ?? current) as AdminSystemAlertsResponse, new Set(fingerprints), status, staysIn(view)),
        rollbackOnError: true,
        populateCache: false,
      })
      const { changedGroups } = await request
      setSelected(new Set())
      if (changedGroups === 0) toast('Nothing changed. Someone may have done this already.', 'info')
      else toast(`${pluralize(changedGroups, 'alert')} ${DONE_WORDS[status]}.`, 'success')
      router.refresh()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The alerts could not be changed. Try again.', 'error')
    }
  }

  const selectAll = selectable.length > 0 && (
    <SelectAlertCheckbox
      label="Select all alerts on this page"
      checked={allChosen}
      partly={chosen.length > 0 && !allChosen}
      onChange={toggleAll}
    />
  )

  const columns: Column<AdminErrorGroup>[] = [
    {
      header: (
        <span className="flex items-center gap-3">
          {selectAll}
          Problem
        </span>
      ),
      cell: (group) => (
        <div className="flex items-start gap-3">
          {group.status !== 'resolved' && (
            <span className="pt-0.5">
              <SelectAlertCheckbox
                label={`Select: ${group.message}`}
                checked={selected.has(group.fingerprint)}
                onChange={() => toggle(group)}
              />
            </span>
          )}
          <ErrorGroupMessage group={group} />
        </div>
      ),
    },
    ...ERROR_GROUP_COLUMNS,
  ]

  const filtered = FILTERS.some((name) => url.get(name))
  const clearFilters = () => url.setFilter(Object.fromEntries(FILTERS.map((name) => [name, null])))

  return (
    <div className="space-y-5">
      <SystemTabIntro
        title="Alerts"
        actions={
          <AdminButton icon={Archive} onClick={() => setResolvingOld(true)}>
            Resolve old alerts
          </AdminButton>
        }
      >
        Problems to act on. An alert needs attention when it is new, critical or an error, and was seen in the last{' '}
        {summary?.attentionWindowDays ?? 7} days. That is the number in the sidebar. If the problem happens again, a resolved alert comes back right away
        and an acknowledged one within 7 days, or 24 hours when it is critical.
      </SystemTabIntro>

      <SystemFilterBar onClear={filtered ? clearFilters : undefined}>
        <FilterSelect
          label="Show"
          value={view}
          onChange={(value) => url.setFilter({ view: value === 'attention' ? null : value })}
          options={viewOptions(summary)}
          allLabel={null}
          className="max-md:col-span-2 md:w-52"
        />
        <FilterSearch
          label="Search"
          value={url.get('q')}
          onChange={(q) => url.setSearch({ q })}
          placeholder="Message or operation"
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
      </SystemFilterBar>

      {list?.ignoreListUnavailable && (
        <AdminLoadWarning
          message="The ignore list could not be read, so ignored alerts are shown and counted too."
          onRetry={() => void query.mutate()}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-admin-fg-muted">
        {selectAll && (
          <label className="flex min-h-10 cursor-pointer items-center gap-2 font-medium text-admin-fg md:hidden">
            {selectAll}
            Select all
          </label>
        )}
        <p ref={countRef} tabIndex={-1} className="tabular-nums outline-none">
          {summary ? <AlertCounts summary={summary} /> : query.error ? 'The counts could not be read.' : 'Counting alerts…'}
        </p>
      </div>

      <AdminDataTable
        label="Alerts"
        columns={columns}
        data={rows}
        keyExtractor={(group) => group.fingerprint}
        loading={query.isLoading}
        error={query.error ? query.error.message : null}
        onRetry={() => void query.mutate()}
        onRowClick={setOpened}
        rowAriaLabel={(group) => `Open details: ${group.message}`}
        rowActions={(group) =>
          group.status === 'resolved' ? null : (
            <div className="flex justify-end gap-2">
              {group.status === 'new' && (
                <AdminButton
                  size="sm"
                  variant="ghost"
                  aria-label={`Acknowledge: ${group.message}`}
                  onClick={() => void change([group], 'acknowledged')}
                >
                  Acknowledge
                </AdminButton>
              )}
              <AdminButton
                size="sm"
                aria-label={`Resolve: ${group.message}`}
                onClick={() => void change([group], 'resolved')}
              >
                Resolve
              </AdminButton>
            </div>
          )
        }
        emptyTitle={isAttention && !filtered ? 'Nothing needs attention' : 'No alerts match'}
        emptyDescription={
          isAttention && !filtered
            ? 'Older alerts and warnings may still be open.'
            : 'Try another filter, or show all open alerts.'
        }
        emptyAction={
          filtered ? (
            <AdminButton onClick={clearFilters}>Clear filters</AdminButton>
          ) : view !== 'open' ? (
            <AdminButton onClick={() => url.setFilter({ view: 'open' })}>Show all open alerts</AdminButton>
          ) : undefined
        }
      />

      {chosen.length > 0 && (
        <AlertSelectionBar
          count={chosen.length}
          canAcknowledge={chosen.some((group) => group.status === 'new')}
          onAcknowledge={() => void change(chosen.filter((group) => group.status === 'new'), 'acknowledged')}
          onResolve={() => void change(chosen, 'resolved')}
          onClear={() => setSelected(new Set())}
        />
      )}

      {total > PAGE_SIZE && (
        <AdminPagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={url.setPage}
          pageSize={PAGE_SIZE}
          totalItems={total}
          busy={query.isLoading}
        />
      )}

      <AdminErrorDetailDrawer
        group={opened}
        onClose={() => setOpened(null)}
        onChanged={() => {
          void query.mutate()
          router.refresh()
        }}
      />
      <ResolveOldAlertsDialog
        open={resolvingOld}
        onOpenChange={setResolvingOld}
        onResolved={() => {
          void query.mutate()
          router.refresh()
        }}
      />
    </div>
  )
}

function AlertCounts({ summary }: { summary: AdminAlertSummary }) {
  const { open } = summary
  return (
    <>
      <span className="font-semibold text-admin-fg">{formatNumber(summary.needsAttention)}</span>{' '}
      {summary.needsAttention === 1 ? 'needs' : 'need'} attention. {formatNumber(open.total)} open in all:{' '}
      {formatNumber(open.critical)} critical, {pluralize(open.error, 'error')}, {pluralize(open.warning, 'warning')}.
    </>
  )
}
