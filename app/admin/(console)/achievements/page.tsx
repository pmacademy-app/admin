import React from 'react'
import { AchievementsService } from '@/lib/admin/achievements-service'
import { AchievementsWorkspace } from '@/components/admin/achievements/AchievementsWorkspace'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/achievements')

export default async function AdminAchievementsPage() {
  const { kpis, failed } = await AchievementsService.getOverview()

  return <AchievementsWorkspace kpis={kpis} loadFailed={failed} />
}