'use client'

import React from 'react'
import { Award, Medal, Trophy } from 'lucide-react'
import { AdminBadgeCard } from '@/components/admin/achievements/AdminBadgeCard'
import { BadgeDetailDrawer, type OpenBadge } from '@/components/admin/achievements/BadgeDetailDrawer'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { BADGE_CATEGORIES } from '@/config/badges'
import type { AdminBadgeKpis, AdminBadgeOverview } from '@/lib/admin/achievements-aggregation'
import { pluralize } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

interface BadgesWorkspaceProps {
  badges: AdminBadgeOverview[]
  kpis: AdminBadgeKpis
  loadFailed: boolean
  opened: OpenBadge
}

/** The first one is what the page shows when nothing is chosen. */
const SORTS = [
  { value: 'awardCount-desc', label: 'Most earned first' },
  { value: 'awardCount-asc', label: 'Least earned first' },
  { value: 'name-asc', label: 'Name, A to Z' },
  { value: 'name-desc', label: 'Name, Z to A' },
]

export function BadgesWorkspace({ badges, kpis, loadFailed, opened }: BadgesWorkspaceProps) {
  const { params, isPending, setParams, setFilter, setSearch, refresh } = useUrlParams()
  const search = params.get('search') ?? ''
  const category = params.get('category') ?? ''
  const openKey = params.get('badge')
  const isFiltered = search !== '' || category !== ''
  const listIsLoading = isPending && openKey === opened.key

  const sortBy = (value: string) => {
    const [sort, sortDir] = value === SORTS[0].value ? [null, null] : value.split('-')
    setFilter({ sort, sortDir })
  }

  return (
    <AdminPageShell
      title="Badges"
      description="What each badge is for, and who earned it."
      icon={Medal}
      kpiGridClassName="sm:grid-cols-3 lg:grid-cols-3"
      kpis={
        <>
          <AdminKpiCard
            title="Badges"
            value={loadFailed ? null : kpis.totalBadges}
            subtitle="Different badges to earn"
            icon={Medal}
          />
          <AdminKpiCard
            title="Times earned"
            value={loadFailed ? null : kpis.totalAwards}
            subtitle="By all learners, since launch"
            icon={Award}
          />
          <AdminKpiCard
            title="Earned most"
            value={loadFailed ? null : (kpis.mostAwarded?.name ?? 'None yet')}
            subtitle={kpis.mostAwarded ? `By ${pluralize(kpis.mostAwarded.count, 'person', 'people')}` : undefined}
            icon={Trophy}
            className="max-sm:col-span-2"
          />
        </>
      }
      toolbar={
        <>
          <AdminSearchInput
            value={search}
            onValueChange={(value) => setSearch({ search: value.trim() })}
            placeholder="Badge name or description"
            aria-label="Search badges"
            className="w-full sm:max-w-xs sm:flex-1"
          />
          <div className="flex w-full gap-2 sm:w-auto">
            <AdminSelect
              controlSize="sm"
              aria-label="Category"
              value={category}
              onChange={(event) => setFilter({ category: event.target.value })}
            >
              <option value="">All categories</option>
              {BADGE_CATEGORIES.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </AdminSelect>
            <AdminSelect
              controlSize="sm"
              aria-label="Sort by"
              value={params.has('sort') ? `${params.get('sort')}-${params.get('sortDir') ?? 'desc'}` : SORTS[0].value}
              onChange={(event) => sortBy(event.target.value)}
            >
              {SORTS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </AdminSelect>
          </div>
          {isFiltered && !loadFailed && (
            <p role="status" className="text-xs tabular-nums text-admin-fg-muted">
              {badges.length} of {pluralize(kpis.totalBadges, 'badge')}
            </p>
          )}
        </>
      }
    >
      {loadFailed ? (
        <AdminErrorState title="The badges could not be loaded" onRetry={refresh} />
      ) : badges.length === 0 ? (
        <AdminEmptyState
          icon={Medal}
          title="No badge matches"
          description="Try a shorter search or another category."
          action={
            <AdminButton onClick={() => setFilter({ search: null, category: null })}>Clear search and category</AdminButton>
          }
        />
      ) : (
        <ul
          className={cn(
            'grid grid-cols-1 gap-3 transition-opacity sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4',
            listIsLoading && 'opacity-60'
          )}
        >
          {badges.map((badge) => (
            <li key={badge.key}>
              <AdminBadgeCard badge={badge} onSelect={() => setParams({ badge: badge.key })} />
            </li>
          ))}
        </ul>
      )}

      <BadgeDetailDrawer
        badgeKey={openKey}
        opened={opened}
        onClose={() => setParams({ badge: null })}
        refresh={refresh}
      />
    </AdminPageShell>
  )
}
