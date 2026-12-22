'use client'

import React, { useCallback, useState } from 'react'
import { Filter, RefreshCw } from 'lucide-react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminErrorSeverityBadge, AdminErrorStatusBadge } from '@/components/admin/system/AdminErrorBadges'
import { AdminErrorDetailDrawer } from '@/components/admin/system/AdminErrorDetailDrawer'
import { AdminIgnoredBadge, AdminRegressionBadge } from '@/components/admin/system/AdminIncidentDetails'
import { useIsMounted } from '@/lib/admin/use-is-mounted'
import { useApiQuery } from '@/lib/api/hooks'
import { ADMIN_LIST_SWR_CONFIG } from '@/components/admin/shell/admin-swr-config'
import type { AdminErrorGroup, AdminErrorGroupResult } from '@/lib/admin/types'
import type { AdminSystemErrorsResponse } from '@/lib/api/contracts/admin'
import type { ErrorCategory } from '@/lib/monitoring/logger'

interface AdminSystemErrorsViewProps {
  initial: AdminErrorGroupResult
}

const SEVERITIES = ['all', 'critical', 'error', 'warning'] as const
const CATEGORIES: readonly ('all' | ErrorCategory)[] = ['all', 'auth', 'verification', 'queue', 'resend', 'webhook', 'cron', 'system']
const STATUSES = ['all', 'new', 'acknowledged', 'resolved'] as const
const APPS = ['all', 'web', 'admin'] as const

/**
 * Errors tab (spec §7.5): grouped operational failures from `system_errors`,
 * filterable by severity, category, status, app and release, with pagination and
 * newest last-seen first. Groups on the monitoring ignore list are hidden unless
 * "Show ignored" is on. Rows open a detail drawer; lifecycle status and the ignore
 * list can be changed from there.
 */
export function AdminSystemErrorsView({ initial }: AdminSystemErrorsViewProps) {
  const [severity, setSeverity] = useState('all')
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('all')
  const [app, setApp] = useState('all')
  const [releaseInput, setReleaseInput] = useState('')
  const [release, setRelease] = useState('')
  const [showIgnored, setShowIgnored] = useState(false)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<AdminErrorGroup | null>(null)
  const mounted = useIsMounted()

  const query = new URLSearchParams({
    severity,
    category,
    status,
    app,
    ...(release ? { release } : {}),
    ...(showIgnored ? { showIgnored: 'true' } : {}),
    page: String(page),
    pageSize: '25',
  })
  const swrKey = `/api/admin/system/errors?${query.toString()}`
  const {
    data: queryData,
    error: apiError,
    isLoading,
    mutate: revalidateErrors,
  } = useApiQuery<AdminSystemErrorsResponse>(swrKey, {
    fallbackData: initial,
    ...ADMIN_LIST_SWR_CONFIG,
  })

  const data = queryData || initial
  const loading = isLoading
  const error =
    apiError?.message ||
    (data && 'success' in data && !data.success ? (data as AdminSystemErrorsResponse).error || 'Failed to load system errors.' : null)

  const refresh = useCallback(() => {
    void revalidateErrors()
  }, [revalidateErrors])

  const formatDateTime = (iso: string) => {
    if (!mounted || !iso) return ''
    try {
      return new Date(iso).toLocaleString()
    } catch {
      return iso
    }
  }

  const columns: Column<AdminErrorGroup>[] = [
    {
      header: 'Severity',
      cell: (g) => <AdminErrorSeverityBadge severity={g.severity} />,
    },
    {
      header: 'Error',
      cell: (g) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-xs font-semibold text-admin-fg font-mono">{g.operation}</p>
            {g.regression && <AdminRegressionBadge />}
            {g.ignored && <AdminIgnoredBadge />}
          </div>
          <p className="text-[11px] text-admin-fg-muted truncate max-w-[320px]">{g.message}</p>
        </div>
      ),
    },
    {
      header: 'Area',
      cell: (g) => (
        <div className="flex flex-col items-start gap-1">
          <span className="px-2 py-0.5 rounded bg-admin-surface-raised text-admin-fg-muted text-[10px] font-mono uppercase">
            {g.category}
          </span>
          {g.app && <span className="text-[10px] font-mono text-admin-fg-subtle">{g.app}</span>}
        </div>
      ),
    },
    {
      header: 'Occurrences',
      cell: (g) => <span className="font-mono text-xs text-admin-fg">{g.occurrences}</span>,
    },
    {
      header: 'First Seen',
      cell: (g) => (
        <span className="font-mono text-[11px] text-admin-fg-muted">{formatDateTime(g.firstSeen)}</span>
      ),
    },
    {
      header: 'Last Seen',
      cell: (g) => (
        <span className="font-mono text-[11px] text-admin-fg-muted">{formatDateTime(g.lastSeen)}</span>
      ),
    },
    {
      header: 'Status',
      cell: (g) => <AdminErrorStatusBadge status={g.status} />,
    },
  ]

  return (
    <div className="space-y-6">
      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-admin-surface/50 border border-admin-border rounded-xl">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-admin-fg-muted" />
            <span className="text-admin-fg-muted font-medium">Severity:</span>
            <select
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value)
                setPage(1)
              }}
              aria-label="Filter by severity"
              className="px-2.5 py-1 text-xs rounded-lg border border-admin-border bg-admin-surface text-admin-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/30"
            >
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s === 'all' ? 'All Severities' : s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-admin-fg-muted font-medium">Category:</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value)
                setPage(1)
              }}
              aria-label="Filter by category"
              className="px-2.5 py-1 text-xs rounded-lg border border-admin-border bg-admin-surface text-admin-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/30"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'All Categories' : c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-admin-fg-muted font-medium">Status:</span>
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value)
                setPage(1)
              }}
              aria-label="Filter by status"
              className="px-2.5 py-1 text-xs rounded-lg border border-admin-border bg-admin-surface text-admin-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/30"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s === 'all' ? 'All Statuses' : s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-admin-fg-muted font-medium">App:</span>
            <select
              value={app}
              onChange={(e) => {
                setApp(e.target.value)
                setPage(1)
              }}
              aria-label="Filter by app"
              className="px-2.5 py-1 text-xs rounded-lg border border-admin-border bg-admin-surface text-admin-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/30"
            >
              {APPS.map((a) => (
                <option key={a} value={a}>
                  {a === 'all' ? 'All Apps' : a === 'web' ? 'Learner site (web)' : 'Admin console'}
                </option>
              ))}
            </select>
          </div>
          <form
            className="flex items-center gap-1.5 text-xs"
            onSubmit={(e) => {
              e.preventDefault()
              setRelease(releaseInput.trim())
              setPage(1)
            }}
          >
            <label htmlFor="errors-release-filter" className="text-admin-fg-muted font-medium">
              Release:
            </label>
            <input
              id="errors-release-filter"
              value={releaseInput}
              onChange={(e) => setReleaseInput(e.target.value)}
              onBlur={() => {
                if (releaseInput.trim() !== release) {
                  setRelease(releaseInput.trim())
                  setPage(1)
                }
              }}
              placeholder="commit (12 chars)"
              maxLength={40}
              spellCheck={false}
              className="w-36 px-2.5 py-1 text-xs font-mono rounded-lg border border-admin-border bg-admin-surface text-admin-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/30"
            />
          </form>
          <label className="flex items-center gap-1.5 text-xs text-admin-fg-muted font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={showIgnored}
              onChange={(e) => {
                setShowIgnored(e.target.checked)
                setPage(1)
              }}
              className="accent-admin-accent"
            />
            Show ignored
            {!showIgnored && (data.ignoredHidden ?? 0) > 0 && (
              <span className="text-admin-fg-subtle">({data.ignoredHidden} hidden)</span>
            )}
          </label>
        </div>
        <button
          type="button"
          onClick={refresh}
          className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-admin-border bg-admin-surface hover:bg-admin-surface-raised text-admin-fg transition-colors flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {data.ignoreListUnavailable && (
        <p className="text-[11px] text-warning">
          The ignore list could not be read, so ignored groups are shown too.
        </p>
      )}

      {error ? (
        <AdminErrorState
          title="Unable to load system errors"
          description="Something went wrong while loading the error log."
          error={error}
          onRetry={refresh}
        />
      ) : loading && data.groups.length === 0 ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading system errors">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-14 rounded-xl bg-admin-surface border border-admin-border animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <AdminDataTable
            columns={columns}
            data={data.groups}
            keyExtractor={(g) => g.fingerprint}
            onRowClick={(g) => setSelected(g)}
            rowAriaLabel={(g) => `Open details for ${g.operation}`}
            emptyTitle="No system errors found"
            emptyDescription="No operational failure records match the current filters."
          />
          <AdminPagination
            currentPage={data.page}
            totalPages={data.totalPages}
            onPageChange={setPage}
            pageSize={data.pageSize}
            totalItems={data.total}
          />
        </>
      )}

      <AdminErrorDetailDrawer
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
        onStatusChange={() => {
          refresh()
        }}
        onIgnoreChange={() => {
          refresh()
        }}
        group={selected}
      />
    </div>
  )
}