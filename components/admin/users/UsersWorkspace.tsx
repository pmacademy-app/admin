'use client'

import React from 'react'
import { Activity, ExternalLink, Flame, TrendingUp, UserPlus, Users } from 'lucide-react'
import { AdminAvatar } from '@/components/admin/ui/AdminAvatar'
import { adminButtonClass, AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { UserDetailDrawer, type SelectedUser } from '@/components/admin/users/UserDetailDrawer'
import { UsersFilterBar } from '@/components/admin/users/UsersFilterBar'
import { formatDate, formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminUserFilters, AdminUserListRow, AdminUsersKpis } from '@/lib/admin/types'
import { parseUserFilters, serializeUserFilters } from '@/lib/admin/users-aggregation'
import { learnerUrl } from '@/lib/learner-url'
import { getLevelTitle } from '@/lib/xp/xp'

interface UsersWorkspaceProps {
  users: AdminUserListRow[]
  /** People who match the search and filters, on every page together. */
  total: number
  loadFailed: boolean
  page: number
  pageSize: number
  kpis: AdminUsersKpis
  selected: SelectedUser
}

/** Every parameter a filter can use, so a filter that was switched off leaves the address. */
const FILTER_PARAMS = Object.keys(parseUserFilters({})).filter((key) => key !== 'sort' && key !== 'sortDir')
const NO_FILTERS = Object.fromEntries(FILTER_PARAMS.map((key) => [key, null]))

const COLUMNS: Column<AdminUserListRow>[] = [
  {
    header: 'Person',
    cell: (user) => (
      <div className="flex min-w-0 items-center gap-3">
        <AdminAvatar name={user.fullName} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-semibold text-admin-fg">{user.fullName}</p>
          <p className="truncate text-xs text-admin-fg-muted">{user.email}</p>
        </div>
      </div>
    ),
  },
  {
    header: 'Status',
    cell: (user) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <AdminStatusBadge status={user.isAdmin ? 'admin' : 'learner'} />
        {user.isEmailSuppressed && <AdminStatusBadge status="suppressed" label="Email blocked" tone="warning" />}
      </div>
    ),
  },
  {
    header: 'Course progress',
    cell: (user) => (
      <div className="flex w-32 items-center gap-2">
        <AdminProgressBar value={user.progressPct} showValue={false} className="flex-1" />
        <span className="w-9 text-right text-xs tabular-nums text-admin-fg-muted">{Math.round(user.progressPct)}%</span>
      </div>
    ),
  },
  {
    header: 'Level',
    sortable: true,
    sortKey: 'level',
    cell: (user) => (
      <span className="text-xs">
        <span className="tabular-nums text-admin-fg">{user.level}</span>{' '}
        <span className="text-admin-fg-muted">{getLevelTitle(user.level)}</span>
      </span>
    ),
  },
  {
    header: 'XP',
    sortable: true,
    sortKey: 'totalXp',
    className: 'tabular-nums',
    cell: (user) => formatNumber(user.totalXp),
  },
  {
    header: 'Streak',
    sortable: true,
    sortKey: 'streakDays',
    cell: (user) =>
      user.streakDays > 0 ? (
        <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
          <Flame aria-hidden="true" className="size-3.5 text-admin-accent" />
          {pluralize(user.streakDays, 'day')}
        </span>
      ) : (
        <span className="text-admin-fg-muted">None</span>
      ),
  },
  {
    header: 'Last active',
    className: 'tabular-nums whitespace-nowrap',
    cell: (user) => (user.lastActiveAt ? formatDate(user.lastActiveAt) : <span className="text-admin-fg-muted">Never</span>),
  },
  {
    header: 'Joined',
    sortable: true,
    sortKey: 'createdAt',
    className: 'tabular-nums whitespace-nowrap',
    cell: (user) => formatDate(user.createdAt),
  },
]

function PortfolioLink({ user }: { user: AdminUserListRow }) {
  if (!user.hasPublicPortfolio || !user.username) return null
  return (
    <a
      href={learnerUrl(`/p/${user.username}`)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Portfolio of ${user.fullName}, opens in a new tab`}
      className={adminButtonClass({ size: 'sm' })}
    >
      <ExternalLink aria-hidden="true" className="size-3.5" />
      Portfolio
    </a>
  )
}

export function UsersWorkspace({ users, total, loadFailed, page, pageSize, kpis, selected }: UsersWorkspaceProps) {
  const { params, isPending, setParams, setFilter, setSearch, setPage } = useUrlParams()
  const filters = parseUserFilters(Object.fromEntries(params))
  const search = params.get('search') ?? ''
  const openUserId = params.get('userId')
  const isFiltered = search !== '' || FILTER_PARAMS.some((key) => params.has(key))
  // Opening a person does not change the list, so its rows stay as they are.
  const listIsLoading = isPending && openUserId === selected.userId

  const changeFilters = (next: AdminUserFilters) => setFilter({ ...NO_FILTERS, ...serializeUserFilters(next) })
  const clearAll = () => setFilter({ ...NO_FILTERS, search: null })

  return (
    <AdminPageShell
      title="Users"
      description="Find a person, see how they are doing and manage their account."
      icon={Users}
      kpis={
        <>
          <AdminKpiCard title="All users" value={kpis.totalUsers} subtitle="Signed up since launch" icon={Users} />
          <AdminKpiCard
            title="Active learners"
            value={kpis.activeLearners30d}
            subtitle="Earned XP in the last 30 days"
            icon={Activity}
          />
          <AdminKpiCard title="New sign-ups" value={kpis.newSignups24h} subtitle="Last 24 hours" icon={UserPlus} />
          <AdminKpiCard
            title="Average course progress"
            value={kpis.avgCourseProgressPct === null ? null : `${kpis.avgCourseProgressPct.toFixed(1)}%`}
            subtitle="Across everyone who signed up"
            icon={TrendingUp}
          />
        </>
      }
      toolbar={
        <>
          <AdminSearchInput
            value={search}
            onValueChange={(value) => setSearch({ search: value.trim() })}
            placeholder="Name or email"
            aria-label="Search users"
            className="w-full sm:max-w-md sm:flex-1"
          />
          {!loadFailed && (
            <p role="status" className="text-xs tabular-nums text-admin-fg-muted">
              {isFiltered && kpis.totalUsers !== null
                ? `${formatNumber(total)} of ${pluralize(kpis.totalUsers, 'user')}`
                : pluralize(total, 'user')}
            </p>
          )}
        </>
      }
    >
      <UsersFilterBar filters={filters} onFiltersChange={changeFilters} onClear={() => setFilter(NO_FILTERS)} />

      <AdminDataTable
        label="Users"
        columns={COLUMNS}
        data={users}
        keyExtractor={(user) => user.id}
        loading={listIsLoading}
        error={loadFailed ? 'The user list could not be loaded' : null}
        // The list starts with the newest people when nothing else is chosen.
        sort={{ key: filters.sort ?? 'createdAt', dir: filters.sortDir ?? 'desc' }}
        onSortChange={({ key, dir }) => setFilter({ sort: key, sortDir: dir })}
        onRowClick={(user) => setParams({ userId: user.id })}
        rowAriaLabel={(user) => `Open ${user.fullName}`}
        rowActions={(user) => <PortfolioLink user={user} />}
        emptyTitle={isFiltered ? 'Nobody matches' : 'Nobody has signed up yet'}
        emptyDescription={isFiltered ? 'Try a shorter search or fewer filters.' : 'New users appear here.'}
        emptyAction={isFiltered ? <AdminButton onClick={clearAll}>Clear search and filters</AdminButton> : undefined}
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

      <UserDetailDrawer userId={openUserId} selected={selected} onClose={() => setParams({ userId: null })} />
    </AdminPageShell>
  )
}
