import React from 'react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { certificateTypeLabel } from '@/components/admin/achievements/certificate-type'
import { RecordList, RecordRow } from '@/components/admin/users/detail-rows'
import { formatDate, humanizeKey, pluralize } from '@/lib/admin/format'
import type { AdminUserDetail } from '@/lib/admin/types'

const CAPSTONE_STATUS: Record<string, { label: string; status: string }> = {
  submitted: { label: 'Waiting for review', status: 'pending' },
  reviewed: { label: 'Reviewed', status: 'success' },
}

export function UserAchievementsTab({ user }: { user: AdminUserDetail }) {
  const { badges, certificates, capstones = [] } = user.achievements

  return (
    <>
      <AdminSection title="Badges" meta={badges.length > 0 && `${badges.length} earned`}>
        {badges.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">No badges yet.</p>
        ) : (
          <RecordList>
            {badges.map((badge) => (
              <RecordRow key={badge.id} title={badge.name} detail={badge.description}>
                {formatDate(badge.earnedAt)}
              </RecordRow>
            ))}
          </RecordList>
        )}
      </AdminSection>

      <AdminSection
        title="Certificates"
        meta={user.certificatesCount > 0 && pluralize(user.certificatesCount, 'certificate')}
      >
        {certificates.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">No certificates yet.</p>
        ) : (
          <RecordList>
            {certificates.map((certificate) => (
              <RecordRow
                key={certificate.id}
                title={certificateTypeLabel(certificate.type)}
                detail={<span className="font-mono">{certificate.code}</span>}
              >
                {certificate.isTest && <AdminStatusBadge status="test" tone="warning" />}
                {formatDate(certificate.issuedAt)}
              </RecordRow>
            ))}
          </RecordList>
        )}
      </AdminSection>

      <AdminSection title="Capstones" meta={capstones.length > 0 && `${capstones.length} submitted`}>
        {capstones.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">No capstones yet.</p>
        ) : (
          <RecordList>
            {capstones.map((capstone) => (
              <RecordRow
                key={capstone.id}
                title={capstone.moduleTitle}
                detail={`Submitted ${formatDate(capstone.submittedAt)}`}
              >
                {capstone.isPublic && <AdminStatusBadge status="published" label="Public" />}
                <AdminStatusBadge
                  status={CAPSTONE_STATUS[capstone.status]?.status ?? capstone.status}
                  label={CAPSTONE_STATUS[capstone.status]?.label ?? humanizeKey(capstone.status)}
                />
              </RecordRow>
            ))}
          </RecordList>
        )}
      </AdminSection>
    </>
  )
}
