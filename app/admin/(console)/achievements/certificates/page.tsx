import React from 'react'
import type { OpenCertificate } from '@/components/admin/achievements/CertificateDetailDrawer'
import { CertificatesWorkspace } from '@/components/admin/achievements/CertificatesWorkspace'
import { AchievementsService } from '@/lib/admin/achievements-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/achievements/certificates')

interface AdminCertificatesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const PAGE_SIZE = 25

async function readCertificate(id: string | null): Promise<OpenCertificate> {
  if (!id) return { id, certificate: null, failed: false }
  try {
    return { id, certificate: await AchievementsService.getCertificateDetail(id), failed: false }
  } catch (error) {
    console.error('[admin] certificate details failed', error)
    return { id, certificate: null, failed: true }
  }
}

export default async function AdminCertificatesPage({ searchParams }: AdminCertificatesPageProps) {
  const params = await searchParams
  const text = (name: string) => (typeof params[name] === 'string' ? params[name] : undefined)
  const page = Math.max(1, Number.parseInt(text('page') ?? '', 10) || 1)

  const [{ certificates, total, kpis, failed }, opened] = await Promise.all([
    AchievementsService.getCertificates(
      text('search'),
      text('type') || null,
      page,
      PAGE_SIZE,
      params.sort === 'learnerName' || params.sort === 'type' ? params.sort : 'issuedAt',
      params.sortDir === 'asc' ? 'asc' : 'desc'
    ),
    readCertificate(text('cert') || null),
  ])

  return (
    <CertificatesWorkspace
      certificates={certificates}
      total={total}
      kpis={kpis}
      loadFailed={failed}
      page={page}
      pageSize={PAGE_SIZE}
      opened={opened}
    />
  )
}
