import React from 'react'
import { AdminCurriculumWorkspace } from '@/components/admin/curriculum/AdminCurriculumWorkspace'
import { CurriculumService } from '@/lib/admin/curriculum-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/curriculum')

export default async function AdminCurriculumPage() {
  const { overview, failed } = await CurriculumService.getCurriculumOverview()
  return <AdminCurriculumWorkspace overview={overview} loadFailed={failed} />
}
