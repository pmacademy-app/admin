import React from 'react'
import { AdminLeaderboardView } from '@/components/admin/achievements/AdminLeaderboardView'
import { parseWeek } from '@/components/admin/achievements/leaderboard-weeks'
import { LeaderboardAdminService } from '@/lib/admin/leaderboard-admin-service'
import { calculateWeekStart } from '@/lib/leaderboard'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/leaderboard')

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AdminLeaderboardPage({ searchParams }: PageProps) {
  const params = await searchParams
  const text = (name: string) => (typeof params[name] === 'string' ? params[name] : undefined)
  const thisWeek = calculateWeekStart()
  const data = await LeaderboardAdminService.getLeaderboardData({
    weekStart: parseWeek(text('week'), thisWeek),
    search: text('search'),
    tier: text('tier'),
    anomaliesOnly: params.anomalies === '1',
    page: Number(text('page')) || 1,
  })

  return <AdminLeaderboardView data={data} thisWeek={thisWeek} />
}
