import React from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getCurriculumModuleMeta } from '@/lib/admin/curriculum-meta'
import { CurriculumService } from '@/lib/admin/curriculum-service'
import { pageMetadata } from '@/lib/admin/navigation'
import { AdminModuleDetailView } from '@/components/admin/curriculum/AdminModuleDetailView'

export const revalidate = 0

interface PageProps {
  params: Promise<{ moduleSlug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const name = getCurriculumModuleMeta((await params).moduleSlug)?.name
  return name ? { title: name } : pageMetadata('/admin/curriculum/*')
}

export default async function AdminModuleDetailPage({ params }: PageProps) {
  const { moduleSlug } = await params
  const { module, failed, ratingsFailed } = await CurriculumService.getModuleDetail(moduleSlug)
  if (!module) notFound()

  return <AdminModuleDetailView module={module} loadFailed={failed} ratingsFailed={ratingsFailed} />
}