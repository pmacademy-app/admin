'use client'

import React from 'react'
import { CalendarDays, Clock3, ExternalLink, FileBadge } from 'lucide-react'
import { CertificateDetailDrawer, type OpenCertificate } from '@/components/admin/achievements/CertificateDetailDrawer'
import { certificateTypeLabel } from '@/components/admin/achievements/certificate-type'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminFilterGroup, type AdminFilterOption } from '@/components/admin/ui/AdminFilterGroup'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import type { AdminCertificateKpis, AdminCertificateRow } from '@/lib/admin/achievements-aggregation'
import { formatDate, pluralize } from '@/lib/admin/format'
import { learnerUrl } from '@/lib/learner-url'

interface CertificatesWorkspaceProps {
  certificates: AdminCertificateRow[]
  /** Certificates that match the search and type, on every page together. */
  total: number
  kpis: AdminCertificateKpis
  loadFailed: boolean
  page: number
  pageSize: number
  opened: OpenCertificate
}

type TypeFilter = '' | 'full_curriculum' | 'module_completion'

const TYPES: AdminFilterOption<TypeFilter>[] = [
  { value: '', label: 'All' },
  { value: 'full_curriculum', label: 'Full course' },
  { value: 'module_completion', label: 'Module' },
]

const COLUMNS: Column<AdminCertificateRow>[] = [
  {
    header: 'Learner',
    sortable: true,
    sortKey: 'learnerName',
    cell: (certificate) => <span className="font-semibold text-admin-fg">{certificate.learnerName}</span>,
  },
  {
    header: 'Type',
    sortable: true,
    sortKey: 'type',
    cell: (certificate) => (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {certificateTypeLabel(certificate.type)}
        {certificate.isTest && <AdminStatusBadge status="test" label="Test" tone="warning" />}
      </span>
    ),
  },
  {
    header: 'Code',
    className: 'font-mono',
    cell: (certificate) => certificate.code,
  },
  {
    header: 'Title on it',
    cell: (certificate) => certificate.careerTitle || <span className="text-admin-fg-muted">None</span>,
  },
  {
    header: 'Issued',
    sortable: true,
    sortKey: 'issuedAt',
    className: 'whitespace-nowrap tabular-nums',
    cell: (certificate) => formatDate(certificate.issuedAt),
  },
]

function VerifyLink({ certificate }: { certificate: AdminCertificateRow }) {
  return (
    <a
      href={learnerUrl(`/verify/${encodeURIComponent(certificate.code)}`)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Verification page of ${certificate.code}, opens in a new tab`}
      className={adminButtonClass({ size: 'sm' })}
    >
      <ExternalLink aria-hidden="true" className="size-3.5" />
      Verify
    </a>
  )
}

export function CertificatesWorkspace({
  certificates,
  total,
  kpis,
  loadFailed,
  page,
  pageSize,
  opened,
}: CertificatesWorkspaceProps) {
  const { params, isPending, setParams, setFilter, setSearch, setPage, refresh } = useUrlParams()
  const search = params.get('search') ?? ''
  const type = TYPES.find(({ value }) => value === params.get('type'))?.value ?? ''
  const openId = params.get('cert')
  const isFiltered = search !== '' || type !== ''
  const listIsLoading = isPending && openId === opened.id

  return (
    <AdminPageShell
      title="Certificates"
      description="Every certificate, with its public verification page."
      icon={FileBadge}
      kpiGridClassName="sm:grid-cols-3 lg:grid-cols-3"
      kpis={
        <>
          <AdminKpiCard
            title="Issued"
            value={loadFailed ? null : kpis.totalIssued}
            subtitle="Since launch, without test certificates"
            icon={FileBadge}
            className="max-sm:col-span-2"
          />
          <AdminKpiCard
            title="This month"
            value={loadFailed ? null : kpis.issuedThisMonth}
            subtitle="Since the first of the month"
            icon={CalendarDays}
          />
          <AdminKpiCard
            title="Last 30 days"
            value={loadFailed ? null : kpis.recentlyIssued}
            subtitle="Up to now"
            icon={Clock3}
          />
        </>
      }
      toolbar={
        <>
          <AdminSearchInput
            value={search}
            onValueChange={(value) => setSearch({ search: value.trim() })}
            placeholder="Learner or code"
            aria-label="Search certificates"
            className="w-full sm:max-w-xs sm:flex-1"
          />
          <AdminFilterGroup label="Type" options={TYPES} value={type} onChange={(value) => setFilter({ type: value })} />
          {isFiltered && !loadFailed && (
            <p role="status" className="text-xs tabular-nums text-admin-fg-muted">
              {pluralize(total, 'certificate')} found
            </p>
          )}
        </>
      }
    >
      <AdminDataTable
        label="Certificates"
        columns={COLUMNS}
        data={certificates}
        keyExtractor={(certificate) => certificate.id}
        loading={listIsLoading}
        error={loadFailed ? 'The certificates could not be loaded' : null}
        onRetry={refresh}
        sort={{ key: params.get('sort') ?? 'issuedAt', dir: params.get('sortDir') === 'asc' ? 'asc' : 'desc' }}
        onSortChange={({ key, dir }) => setFilter({ sort: key, sortDir: dir })}
        onRowClick={(certificate) => setParams({ cert: certificate.id })}
        rowAriaLabel={(certificate) => `Open ${certificate.learnerName}’s certificate ${certificate.code}`}
        rowActions={(certificate) => <VerifyLink certificate={certificate} />}
        emptyTitle={isFiltered ? 'No certificate matches' : 'No certificates yet'}
        emptyDescription={
          isFiltered ? 'Try a shorter search or another type.' : 'A learner gets one when they finish a module or the course.'
        }
        emptyAction={
          isFiltered ? (
            <AdminButton onClick={() => setFilter({ search: null, type: null })}>Clear search and type</AdminButton>
          ) : undefined
        }
      />

      {total > pageSize && (
        <AdminPagination
          currentPage={page}
          totalPages={Math.ceil(total / pageSize)}
          onPageChange={setPage}
          pageSize={pageSize}
          totalItems={total}
          busy={listIsLoading}
        />
      )}

      <CertificateDetailDrawer
        certificateId={openId}
        opened={opened}
        onClose={() => setParams({ cert: null })}
        refresh={refresh}
      />
    </AdminPageShell>
  )
}
