'use client'

import React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, Hammer, Inbox, Search, CheckCircle2, Rocket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { BuildersFilterBar, type BuildersFilterPatch } from '@/components/admin/builders/BuildersFilterBar'
import { BuilderContributionDrawer, type BuilderDrawerDetail } from '@/components/admin/builders/BuilderContributionDrawer'
import { BUILDER_STATUS_VARIANT, builderStatusLabel, type BuildersFilters } from '@/lib/admin/builders-display'
import {
  CONTRIBUTION_TYPE_LABELS,
  type BuilderContributionRow,
  type ContributionStatus,
} from '@/lib/builders/contribution-schema'

export type BuildersListItem = Pick<
  BuilderContributionRow,
  'id' | 'reference' | 'name' | 'email' | 'contribution_type' | 'title' | 'status' | 'created_at' | 'updated_at'
>

export interface BuildersWorkspaceProps {
  list: {
    items: BuildersListItem[]
    total: number
    page: number
    pageSize: number
    filters: BuildersFilters
    failed: boolean
  }
  kpis: { total: number; byStatus: Record<ContributionStatus, number>; failed: boolean }
  detail: BuilderDrawerDetail | null
}

const BASE_PATH = '/admin/builders'
const FILTER_KEYS = ['status', 'type', 'from', 'to', 'q', 'sort'] as const

function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/**
 * Builders workspace: the contribution queue. Filters, sort, page and the open contribution
 * (`?id=`) all live in the URL, so every view is a link and survives a reload. The table turns
 * into cards on phones (AdminDataTable).
 */
export function BuildersWorkspace({ list, kpis, detail }: BuildersWorkspaceProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const activeId = searchParams.get('id')

  const pushParams = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '') next.delete(key)
      else next.set(key, value)
    }
    const qs = next.toString()
    router.push(`${BASE_PATH}${qs ? `?${qs}` : ''}`, { scroll: false })
  }

  const handleFilterChange = (patch: BuildersFilterPatch) => pushParams({ ...patch, page: undefined })
  const handleClear = () =>
    pushParams({ ...Object.fromEntries(FILTER_KEYS.map((key) => [key, undefined])), page: undefined })
  const handlePageChange = (page: number) => pushParams({ page: page > 1 ? String(page) : undefined })
  const openContribution = (id: string) => pushParams({ id })
  const closeDrawer = () => pushParams({ id: undefined })

  const columns: Column<BuildersListItem>[] = [
    {
      header: 'Reference and title',
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-semibold text-admin-accent">{row.reference}</p>
          <p className="break-words font-semibold text-admin-fg md:max-w-xs md:truncate">{row.title}</p>
        </div>
      ),
    },
    {
      header: 'Contributor',
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-admin-fg">{row.name}</p>
          <p className="truncate font-mono text-[11px] text-admin-fg-muted">{row.email}</p>
        </div>
      ),
    },
    {
      header: 'Type',
      cell: (row) => <span>{CONTRIBUTION_TYPE_LABELS[row.contribution_type] ?? row.contribution_type}</span>,
    },
    {
      header: 'Status',
      cell: (row) => (
        <AdminStatusBadge status={BUILDER_STATUS_VARIANT[row.status] ?? 'info'} label={builderStatusLabel(row.status)} />
      ),
    },
    {
      header: 'Submitted',
      cell: (row) => <span className="font-mono text-[11px]">{formatDate(row.created_at)}</span>,
    },
    {
      header: 'Last updated',
      cell: (row) => <span className="font-mono text-[11px]">{formatDate(row.updated_at)}</span>,
    },
  ]

  const totalPages = Math.max(1, Math.ceil(list.total / list.pageSize))
  const kpiValue = (n: number) => (kpis.failed ? 'n/a' : n.toLocaleString())

  return (
    <AdminPageShell
      title="Builders"
      description="Ideas, docs, designs and research sent in through the public Builders form."
      icon={Hammer}
      kpiGridClassName="grid-cols-2 lg:grid-cols-4"
      kpis={
        <>
          <AdminKpiCard title="New" value={kpiValue(kpis.byStatus.new)} subtitle="Waiting for a first look" icon={Inbox} iconColor="text-admin-info" />
          <AdminKpiCard
            title="In review"
            value={kpiValue(kpis.byStatus.under_review + kpis.byStatus.needs_info)}
            subtitle={kpis.failed ? 'Counts unavailable' : `${kpis.byStatus.needs_info.toLocaleString()} need more info`}
            icon={Search}
            iconColor="text-admin-warning"
          />
          <AdminKpiCard
            title="Accepted"
            value={kpiValue(kpis.byStatus.accepted)}
            subtitle={kpis.failed ? 'Counts unavailable' : `${kpis.byStatus.shipped.toLocaleString()} shipped`}
            icon={CheckCircle2}
            iconColor="text-admin-success"
          />
          <AdminKpiCard
            title="Total"
            value={kpiValue(kpis.total)}
            subtitle={kpis.failed ? 'Counts unavailable' : `${kpis.byStatus.closed.toLocaleString()} closed`}
            icon={Rocket}
            iconColor="text-admin-accent"
          />
        </>
      }
    >
      <BuildersFilterBar filters={list.filters} onChange={handleFilterChange} onClear={handleClear} />

      {list.failed ? (
        <AdminEmptyState
          icon={AlertTriangle}
          title="Unable to load contributions"
          description="The contribution list could not be read. Try again, or check that the Builders migration has been applied."
          action={
            <Button type="button" variant="admin" size="sm" onClick={() => router.refresh()}>
              Try again
            </Button>
          }
        />
      ) : (
        <>
          <p className="text-xs font-mono text-admin-fg-subtle">{list.total.toLocaleString()} contributions</p>
          <AdminDataTable
            columns={columns}
            data={list.items}
            keyExtractor={(row) => row.id}
            onRowClick={(row) => openContribution(row.id)}
            rowAriaLabel={(row) => `Open ${row.reference}: ${row.title}`}
            emptyTitle="No contributions here"
            emptyDescription="Nothing matches these filters. Try another status or clear the search."
          />
          {list.total > list.pageSize && (
            <AdminPagination
              currentPage={list.page}
              totalPages={totalPages}
              onPageChange={handlePageChange}
              pageSize={list.pageSize}
              totalItems={list.total}
            />
          )}
        </>
      )}

      <BuilderContributionDrawer open={Boolean(activeId)} detail={detail} onClose={closeDrawer} />
    </AdminPageShell>
  )
}
