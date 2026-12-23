'use client'

import React from 'react'
import Link from 'next/link'
import { ExternalLink, FileBadge } from 'lucide-react'
import { certificateTypeLabel } from '@/components/admin/achievements/certificate-type'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSectionSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { Fact, FactList } from '@/components/admin/users/detail-rows'
import { CertificateCard } from '@/components/certificates/CertificateCard'
import type { AdminCertificateDetail } from '@/lib/admin/achievements-service'
import { formatDateTime, formatNumber } from '@/lib/admin/format'
import type { VerifiedCertificatePayload } from '@/lib/certificates-db'
import { calculateLevel } from '@/lib/xp/xp'

/** The certificate the server has read. It lags behind the address while another one loads. */
export interface OpenCertificate {
  id: string | null
  certificate: AdminCertificateDetail | null
  /** It could not be read, which is not the same as not existing. */
  failed: boolean
}

interface CertificateDetailDrawerProps {
  certificateId: string | null
  opened: OpenCertificate
  onClose: () => void
  refresh: () => void
}

/**
 * The certificate as its public page shows it. Level and title come from the day it was issued,
 * so the preview stays right when the learner has earned more XP since.
 */
function toPreview(certificate: AdminCertificateDetail): VerifiedCertificatePayload {
  return {
    id: certificate.id,
    certificateCode: certificate.code,
    type: certificate.type,
    moduleSlug: null,
    learnerName: certificate.learnerName,
    username: '',
    levelInfo: { ...calculateLevel(certificate.totalXp), level: certificate.level, title: certificate.careerTitle },
    totalXp: certificate.totalXp,
    lessonsCompleted: certificate.lessonsCompleted,
    modulesCompleted: certificate.modulesCompleted,
    issuedAt: certificate.issuedAt,
    isValid: true,
    verificationUrl: certificate.verificationUrl,
    avatarUrl: null,
    portfolioUrl: '',
  }
}

export function CertificateDetailDrawer({ certificateId, opened, onClose, refresh }: CertificateDetailDrawerProps) {
  const isLoaded = opened.id === certificateId
  const certificate = isLoaded ? opened.certificate : null

  return (
    <AdminDrawer
      open={certificateId !== null}
      onOpenChange={(open) => !open && onClose()}
      title={certificate ? `${certificate.learnerName}’s certificate` : 'Certificate'}
      description={certificate?.code}
      size="lg"
      footer={
        certificate ? (
          <a
            href={certificate.verificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={adminButtonClass({ variant: 'secondary' })}
          >
            <ExternalLink aria-hidden="true" className="size-4" />
            Open the verification page
          </a>
        ) : undefined
      }
    >
      {!isLoaded ? (
        <div role="status" aria-label="Loading the certificate">
          <AdminSectionSkeleton />
        </div>
      ) : opened.failed ? (
        <AdminErrorState title="This certificate could not be loaded" onRetry={refresh} />
      ) : !certificate ? (
        <AdminEmptyState
          icon={FileBadge}
          title="This certificate no longer exists"
          description="It may have been deleted together with the account."
        />
      ) : (
        <>
          {certificate.isTest && (
            <AdminAlert variant="warning" title="This is a test certificate" description="It is left out of every total." />
          )}
          <CertificateCard certificate={toPreview(certificate)} />
          <FactList>
            <Fact label="Learner">
              <Link
                href={`/admin/users?userId=${encodeURIComponent(certificate.userId)}`}
                className="font-semibold text-admin-accent underline-offset-2 hover:underline"
              >
                Open their account
              </Link>
            </Fact>
            <Fact label="Type">{certificateTypeLabel(certificate.type)}</Fact>
            <Fact label="Issued">{formatDateTime(certificate.issuedAt)}</Fact>
            <Fact label="Finished by then">
              {formatNumber(certificate.lessonsCompleted)} lessons, {formatNumber(certificate.modulesCompleted)} modules
            </Fact>
            <Fact label="XP by then">{formatNumber(certificate.totalXp)}</Fact>
          </FactList>
        </>
      )}
    </AdminDrawer>
  )
}
