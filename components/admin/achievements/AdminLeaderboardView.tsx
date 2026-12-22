'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  Trophy,
  Zap,
  AlertTriangle,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
} from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { type AdminLeaderboardData } from '@/lib/admin/leaderboard-admin-service'
import { getLeaderboardTier } from '@/lib/leaderboard'
import { cn } from '@/lib/utils'
import { learnerUrl } from '@/lib/learner-url'
import { formatNumber } from '@/lib/admin/format'

interface AdminLeaderboardViewProps {
  initialData: AdminLeaderboardData
}

const TIERS = ['all', 'Elite', 'Diamond', 'Gold', 'Silver', 'Bronze']

export function AdminLeaderboardView({ initialData }: AdminLeaderboardViewProps) {
  const data = initialData
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = searchParams.get('search') ?? ''
  const tierFilter = searchParams.get('tier') ?? 'all'
  const showAnomaliesOnly = searchParams.get('anomalies') === '1'

  /** Search, filters and paging run on the server over the whole board, so they live in the URL. */
  const pushParams = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries({ page: undefined, ...patch })) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    router.push(`${pathname}?${next.toString()}`, { scroll: false })
  }

  if (data.failed) {
    return <AdminErrorState title="Could not load the leaderboard" description="The numbers could not be read. Try again in a minute." />
  }

  const anomalyCount = data.anomalyCount

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Leaderboard & Engagement"
        description="Monitor weekly XP velocity, user tier distribution, privacy opt-outs, and scoring anomalies."
        icon={Trophy}
      />

      {/* Top Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <AdminKpiCard
          title="Active Learners"
          value={formatNumber(data.activeLearners)}
          subtitle={`Week of ${data.weekStart}`}
          icon={Trophy}
        />
        <AdminKpiCard
          title="Weekly XP Awarded"
          value={formatNumber(data.totalWeeklyXp)}
          subtitle="Total XP in current weekly window"
          icon={Zap}
          iconColor="text-admin-accent"
        />
        <AdminKpiCard
          title="Opted-In Learners"
          value={formatNumber(data.optedInLearners)}
          subtitle="Publicly visible on leaderboard"
          icon={Eye}
          iconColor="text-admin-success"
        />
        <AdminKpiCard
          title="Flagged Anomalies"
          value={anomalyCount.toString()}
          subtitle={anomalyCount > 0 ? 'Review velocity spikes' : 'All scores normal'}
          icon={AlertTriangle}
          iconColor={anomalyCount > 0 ? 'text-admin-danger' : 'text-admin-fg-muted'}
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-xl bg-admin-surface border border-admin-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 w-full sm:w-auto flex-1">
          <AdminSearchInput
            value={search}
            onValueChange={(value) => pushParams({ search: value })}
            placeholder="Search by name, username or email"
            className="flex-1 sm:max-w-xs"
          />

          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-admin-fg-muted" />
            <select
              value={tierFilter}
              onChange={(e) => pushParams({ tier: e.target.value === 'all' ? undefined : e.target.value })}
              aria-label="Tier"
              className="text-xs bg-admin-bg border border-admin-border rounded-lg px-2.5 py-1.5 text-admin-fg focus:outline-none focus:border-admin-accent"
            >
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  {t === 'all' ? 'All Tiers' : `${t} Tier`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {anomalyCount > 0 && (
            <button
              type="button"
              onClick={() => pushParams({ anomalies: showAnomaliesOnly ? undefined : '1' })}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5',
                showAnomaliesOnly
                  ? 'bg-admin-danger/15 border-admin-danger/40 text-admin-danger'
                  : 'bg-admin-surface border-admin-border text-admin-fg-muted hover:text-admin-fg'
              )}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Anomalies Only ({anomalyCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Leaderboard Table */}
      <div className="rounded-xl border border-admin-border bg-admin-surface overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-admin-border bg-admin-surface-raised/40 text-xs font-medium text-admin-fg-muted">
                <th className="py-3 px-4 w-16 text-center">Rank</th>
                <th className="py-3 px-4">Learner</th>
                <th className="py-3 px-4 text-center">Tier</th>
                <th className="py-3 px-4 text-center">Consistency (Days)</th>
                <th className="py-3 px-4 text-center">Lessons</th>
                <th className="py-3 px-4 text-center">Weekly XP</th>
                <th className="py-3 px-4 text-center">Streak</th>
                <th className="py-3 px-4 text-center">Privacy</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-admin-border/60 text-xs">
              {data.entries.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-admin-fg-muted">
                    No learners match the current search/filter criteria.
                  </td>
                </tr>
              ) : (
                data.entries.map((entry) => {
                  const tierInfo = getLeaderboardTier(entry.level, entry.totalXp ?? entry.xpEarned)

                  return (
                    <tr
                      key={entry.userId}
                      className={cn(
                        'transition-colors hover:bg-admin-surface-raised/40',
                        entry.isAnomaly && 'bg-admin-danger/5'
                      )}
                    >
                      <td className="py-3 px-4 text-center tabular-nums font-bold text-admin-fg">
                        {entry.rank === null ? '-' : `#${entry.rank}`}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-7 h-7 rounded-full bg-admin-accent-soft text-admin-accent font-bold flex items-center justify-center shrink-0 uppercase text-xs">
                            {entry.name ? entry.name[0] : (entry.username ? entry.username[0] : 'U')}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-admin-fg truncate">
                                {entry.name || `@${entry.username}`}
                              </span>
                              {entry.isAnomaly && (
                                <span className="px-1.5 py-0.2 rounded bg-admin-danger/20 text-admin-danger text-xs font-bold" title={entry.anomalyReason || 'Anomaly'}>
                                  Anomaly
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-admin-fg-muted block truncate tabular-nums">
                              {entry.email || `@${entry.username}`}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-center">
                        <span className={cn('text-xs font-bold capitalize px-2 py-0.5 rounded border', tierInfo.badgeColor)}>
                          {tierInfo.tier}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-center tabular-nums font-semibold text-admin-fg">
                        {entry.daysStudied} / 7d
                      </td>

                      <td className="py-3 px-4 text-center tabular-nums font-semibold text-admin-fg">
                        {entry.lessonsCompleted}
                      </td>

                      <td className="py-3 px-4 text-center tabular-nums font-bold text-admin-accent">
                        +{entry.xpEarned}
                      </td>

                      <td className="py-3 px-4 text-center tabular-nums font-bold text-warning">
                        {entry.currentStreak}d
                      </td>

                      <td className="py-3 px-4 text-center">
                        {entry.isOptedIn ? (
                          <span className="inline-flex items-center gap-1 text-xs text-success font-semibold">
                            <Eye className="w-3 h-3" /> Public
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-admin-fg-muted font-semibold">
                            <EyeOff className="w-3 h-3" /> Hidden
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            href={`/admin/users?userId=${entry.userId}`}
                            className="px-2.5 py-1 rounded bg-admin-bg hover:bg-admin-surface-raised text-xs font-semibold text-admin-fg border border-admin-border transition-colors"
                          >
                            Inspect
                          </Link>
                          {entry.username && (
                            <Link
                              href={learnerUrl(`/p/${entry.username}`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 text-admin-fg-muted hover:text-admin-fg rounded transition-colors"
                              title="View portfolio"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {data.totalPages > 1 && (
        <AdminPagination
          currentPage={data.page}
          totalPages={data.totalPages}
          onPageChange={(page) => pushParams({ page: String(page) })}
          pageSize={data.pageSize}
          totalItems={data.total}
        />
      )}
    </div>
  )
}
