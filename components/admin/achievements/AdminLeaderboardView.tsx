'use client'

import React from 'react'
import { AlertTriangle, EyeOff, Trophy, Users, Zap } from 'lucide-react'
import { parseWeek, weekOptions } from '@/components/admin/achievements/leaderboard-weeks'
import { PersonCell } from '@/components/admin/moderation/PersonCell'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminFilterGroup } from '@/components/admin/ui/AdminFilterGroup'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { formatNumber, formatTime, pluralize } from '@/lib/admin/format'
import type { AdminLeaderboardData, AdminLeaderboardUser } from '@/lib/admin/leaderboard-admin-service'

interface AdminLeaderboardViewProps {
  data: AdminLeaderboardData
  /** The Monday that starts the week learners see now. */
  thisWeek: string
}

const TIERS = ['Elite', 'Diamond', 'Gold', 'Silver', 'Bronze']

const COLUMNS: Column<AdminLeaderboardUser>[] = [
  {
    header: 'Learner',
    cell: (entry) => (
      <div className="space-y-1">
        <PersonCell
          userId={entry.userId}
          name={entry.name || (entry.username ? `@${entry.username}` : 'No name')}
          detail={entry.email}
        />
        {entry.isAnomaly && (
          <p className="flex items-start gap-1 text-xs text-admin-warning">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {entry.anomalyReason ?? 'Unusual score'}
          </p>
        )}
      </div>
    ),
  },
  {
    header: 'Rank',
    className: 'tabular-nums',
    cell: (entry) =>
      entry.rank === null ? (
        <AdminStatusBadge status="hidden" label="Hidden" tone="neutral" />
      ) : (
        <span className="font-semibold text-admin-fg">{formatNumber(entry.rank)}</span>
      ),
  },
  { header: 'Study days', className: 'tabular-nums', cell: (entry) => `${entry.daysStudied} of 7` },
  { header: 'Lessons', className: 'tabular-nums', cell: (entry) => formatNumber(entry.lessonsCompleted) },
  {
    header: 'XP in the week',
    className: 'tabular-nums',
    cell: (entry) => <span className="font-semibold text-admin-fg">{formatNumber(entry.xpEarned)}</span>,
  },
  {
    header: 'Tier and level',
    cell: (entry) => (
      <>
        <span className="text-admin-fg">{entry.tier}</span>
        <p className="text-admin-fg-muted">
          {entry.level} {entry.levelTitle}
        </p>
      </>
    ),
  },
  {
    header: 'Streak',
    className: 'whitespace-nowrap tabular-nums',
    cell: (entry) =>
      entry.currentStreak > 0 ? (
        pluralize(entry.currentStreak, 'day')
      ) : (
        <span className="text-admin-fg-muted">None</span>
      ),
  },
]

export function AdminLeaderboardView({ data, thisWeek }: AdminLeaderboardViewProps) {
  const { params, isPending, setFilter, setSearch, setPage, refresh } = useUrlParams()
  const search = params.get('search') ?? ''
  const tier = TIERS.find((name) => name === params.get('tier')) ?? ''
  const onlyUnusual = params.get('anomalies') === '1'
  const week = parseWeek(params.get('week') ?? undefined, thisWeek)
  const isFiltered = search !== '' || tier !== '' || onlyUnusual
  const known = (value: number) => (data.failed ? null : value)

  return (
    <AdminPageShell
      title="Leaderboard"
      description="Ranked as learners see it: by study days, then lessons, then XP."
      icon={Trophy}
      kpis={
        <>
          <AdminKpiCard
            title="Active learners"
            value={known(data.activeLearners)}
            subtitle={`Of ${formatNumber(data.totalLearners)} with any XP`}
            icon={Users}
          />
          <AdminKpiCard title="XP earned" value={known(data.totalWeeklyXp)} subtitle="By everyone, in the chosen week" icon={Zap} />
          <AdminKpiCard
            title="Hidden learners"
            value={known(data.totalLearners - data.optedInLearners)}
            subtitle="Chose not to be on the board"
            icon={EyeOff}
          />
          <AdminKpiCard
            title="Unusual scores"
            value={known(data.anomalyCount)}
            subtitle="Too high for the lessons done"
            icon={AlertTriangle}
            iconColor={data.anomalyCount > 0 ? 'text-admin-warning' : 'text-admin-fg-muted'}
          />
        </>
      }
      toolbar={
        <>
          <AdminSearchInput
            value={search}
            onValueChange={(text) => setSearch({ search: text.trim() })}
            placeholder="Name, username or email"
            aria-label="Search learners"
            className="w-full sm:max-w-xs sm:flex-1"
          />
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <AdminSelect
              controlSize="sm"
              aria-label="Week"
              className="w-full sm:w-60"
              value={week}
              onChange={({ target }) => setFilter({ week: target.value === thisWeek ? null : target.value })}
            >
              {weekOptions(thisWeek, week).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </AdminSelect>
            <AdminSelect
              controlSize="sm"
              aria-label="Tier"
              className="w-36"
              value={tier}
              onChange={({ target }) => setFilter({ tier: target.value })}
            >
              <option value="">All tiers</option>
              {TIERS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </AdminSelect>
          </div>
          <AdminFilterGroup
            label="Scores"
            options={[
              { value: 'all', label: 'All scores' },
              { value: 'unusual', label: 'Unusual only' },
            ]}
            value={onlyUnusual ? 'unusual' : 'all'}
            onChange={(choice) => setFilter({ anomalies: choice === 'unusual' ? '1' : null })}
          />
        </>
      }
    >
      <p className="text-xs leading-relaxed text-admin-fg-muted">
        A week starts on Monday at {formatTime(`${thisWeek}T00:00:00Z`)}, India time.
        {week !== thisWeek && ' Tier, level and streak are as of today, not of that week.'}
      </p>

      <AdminDataTable
        label="Leaderboard"
        columns={COLUMNS}
        data={data.entries}
        keyExtractor={(entry) => entry.userId}
        loading={isPending}
        error={data.failed ? 'The leaderboard could not be loaded' : null}
        onRetry={refresh}
        emptyTitle={isFiltered ? 'Nobody matches' : 'Nobody has earned XP yet'}
        emptyDescription={
          isFiltered ? 'Try a shorter search, another tier or all scores.' : 'Learners appear here after their first lesson.'
        }
        emptyAction={
          isFiltered ? (
            <AdminButton onClick={() => setFilter({ search: null, tier: null, anomalies: null })}>
              Clear search and filters
            </AdminButton>
          ) : undefined
        }
      />

      {data.total > data.pageSize && (
        <AdminPagination
          currentPage={data.page}
          totalPages={data.totalPages}
          onPageChange={setPage}
          pageSize={data.pageSize}
          totalItems={data.total}
          busy={isPending}
        />
      )}
    </AdminPageShell>
  )
}
