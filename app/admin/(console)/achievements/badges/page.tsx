import React from 'react'
import { BadgesWorkspace } from '@/components/admin/achievements/BadgesWorkspace'
import { AchievementsService } from '@/lib/admin/achievements-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/achievements/badges')

interface AdminBadgesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AdminBadgesPage({ searchParams }: AdminBadgesPageProps) {
  const params = await searchParams
  const text = (name: string) => (typeof params[name] === 'string' ? params[name] : undefined)
  const openKey = text('badge') || null

  const [{ badges, kpis, failed }, badge] = await Promise.all([
    AchievementsService.getBadges(
      text('search'),
      text('category') || null,
      params.sort === 'name' ? 'name' : 'awardCount',
      params.sortDir === 'asc' ? 'asc' : 'desc'
    ),
    openKey ? AchievementsService.getBadgeDetail(openKey) : null,
  ])

  return <BadgesWorkspace badges={badges} kpis={kpis} loadFailed={failed} opened={{ key: openKey, badge }} />
}
