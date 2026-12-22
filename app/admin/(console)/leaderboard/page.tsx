import React from 'react'
import { LeaderboardAdminService } from '@/lib/admin/leaderboard-admin-service'
import { AdminLeaderboardView } from '@/components/admin/achievements/AdminLeaderboardView'

export const revalidate = 0

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AdminLeaderboardPage({ searchParams }: PageProps) {
  const params = await searchParams
  const data = await LeaderboardAdminService.getLeaderboardData({
    search: typeof params.search === 'string' ? params.search : undefined,
    tier: typeof params.tier === 'string' ? params.tier : undefined,
    anomaliesOnly: params.anomalies === '1',
    page: Number(params.page) || 1,
  })

  return <AdminLeaderboardView initialData={data} />
}
