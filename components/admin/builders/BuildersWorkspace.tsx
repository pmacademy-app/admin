'use client'

import React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Hammer } from 'lucide-react'
import {
  BuilderContributionDrawer,
  type BuilderDrawerDetail,
} from '@/components/admin/builders/BuilderContributionDrawer'
import { BuildersFilterBar, isDefaultView } from '@/components/admin/builders/BuildersFilterBar'
import { BuildersKpis } from '@/components/admin/builders/BuildersKpis'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { BUILDER_STATUS_VARIANT, builderStatusLabel, type BuildersFilters } from '@/lib/admin/builders-display'
import { formatDate, pluralize } from '@/lib/admin/format'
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
    /** False when this database has no Builders tables. */
    available: boolean
    failed: boolean
  }
  kpis: { total: number; byStatus: Record<ContributionStatus, number>; available: boolean; failed: boolean }
  detail: BuilderDrawerDetail | null
}

const BASE_PATH = '/admin/builders'
/** Creates the tables that lib/admin/builders-service.ts reads. */
const BUILDERS_MIGRATION = '20261130000001_builder_contributions.sql'
const NO_FILTERS = { status: undefined, type: undefined, from: undefined, to: undefined, q: undefined, sort: undefined }

const COLUMNS: Column<BuildersListItem>[] = [
  {
    header: 'Contribution',
    cell: (row) => (
      <>
        <p className="font-semibold text-admin-fg [overflow-wrap:anywhere] md:line-clamp-2 md:max-w-sm">{row.title}</p>
        <p className="font-normal tabular-nums text-admin-fg-muted">{row.reference}</p>
      </>
    ),
  },
  {
    header: 'From',
    className: '[overflow-wrap:anywhere]',
    cell: (row) => (
      <>
        <p className="font-medium text-admin-fg">{row.name}</p>
        <p className="text-admin-fg-muted">{row.email}</p>
      </>
    ),
  },
  { header: 'Type', cell: (row) => CONTRIBUTION_TYPE_LABELS[row.contribution_type] ?? row.contribution_type },
  {
    header: 'Status',
    cell: (row) => (
      <AdminStatusBadge status={BUILDER_STATUS_VARIANT[row.status] ?? 'info'} label={builderStatusLabel(row.status)} />
    ),
  },
  { header: 'Submitted', className: 'whitespace-nowrap tabular-nums', cell: (row) => formatDate(row.created_at) },
  { header: 'Last updated', className: 'whitespace-nowrap tabular-nums', cell: (row) => formatDate(row.updated_at) },
]

/**
 * What people sent through the public Builders form. Filters, page and the open contribution
 * (`?id=`) live in the address, so every view is a link.
 */
export function BuildersWorkspace({ list, kpis, detail }: BuildersWorkspaceProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isLoading, startLoading] = React.useTransition()

  const pushParams = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const query = next.toString()
    startLoading(() => router.push(query ? `${BASE_PATH}?${query}` : BASE_PATH, { scroll: false }))
  }

  const page = {
    title: 'Builders',
    description: 'Ideas, docs, designs and research that people send in through the public Builders form.',
    icon: Hammer,
  }

  if (!list.available) {
    return (
      <AdminPageShell {...page}>
        <AdminEmptyState
          icon={Hammer}
          title="Builders is not set up in this database yet"
          description={`Nothing can be sent in or shown until two things are in place: the tables from ${BUILDERS_MIGRATION}, and the Builders form on the learner site.`}
        />
      </AdminPageShell>
    )
  }

  const isDefault = isDefaultView(list.filters)
  return (
    <AdminPageShell {...page} kpis={<BuildersKpis {...kpis} failed={kpis.failed || !kpis.available} />}>
      <BuildersFilterBar
        filters={list.filters}
        onChange={(patch) => pushParams({ ...patch, page: undefined })}
        onClear={() => pushParams({ ...NO_FILTERS, page: undefined })}
      />
      <AdminDataTable
        label="Contributions"
        columns={COLUMNS}
        data={list.items}
        keyExtractor={(row) => row.id}
        loading={isLoading}
        error={list.failed ? 'The contributions could not be loaded.' : null}
        onRowClick={(row) => pushParams({ id: row.id })}
        rowAriaLabel={(row) => `Open ${row.reference}: ${row.title}`}
        emptyTitle={isDefault ? 'No new contributions' : 'No contributions match'}
        emptyDescription={
          isDefault ? 'This list shows new ones only. Others may be further along.' : 'Try another filter.'
        }
        emptyAction={
          list.filters.status === 'all' ? undefined : (
            <AdminButton onClick={() => pushParams({ status: 'all', page: undefined })}>Show all statuses</AdminButton>
          )
        }
      />
      {!list.failed && list.total > 0 && list.total <= list.pageSize && (
        <p className="text-xs tabular-nums text-admin-fg-muted">{pluralize(list.total, 'contribution')}</p>
      )}
      {list.total > list.pageSize && (
        <AdminPagination
          currentPage={list.page}
          totalPages={Math.ceil(list.total / list.pageSize)}
          onPageChange={(next) => pushParams({ page: next > 1 ? String(next) : undefined })}
          pageSize={list.pageSize}
          totalItems={list.total}
          busy={isLoading}
        />
      )}
      <BuilderContributionDrawer
        open={searchParams.has('id')}
        detail={detail}
        onClose={() => pushParams({ id: undefined })}
      />
    </AdminPageShell>
  )
}
