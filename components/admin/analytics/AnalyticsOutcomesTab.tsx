'use client'

import React from 'react'
import Link from 'next/link'
import { Award, FolderOpen, Globe, Medal } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { EmptyPeriod } from '@/components/admin/analytics/EmptyPeriod'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { BarList } from '@/components/admin/dashboard/BarList'
import { CHART_ACCENT, TimeSeriesChart } from '@/components/admin/dashboard/TimeSeriesChart'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { pluralize } from '@/lib/admin/format'
import type { AdminOutcomesAnalytics } from '@/lib/admin/types'

export function AnalyticsOutcomesTab({ data, range, read }: { data: AdminOutcomesAnalytics } & TabContext) {
  const { certificatesIssued, capstonesSubmitted, capstonesReviewed, certificateSeries } = data
  const waiting = capstonesSubmitted - capstonesReviewed
  const share = (count: number) => Math.round((count / capstonesSubmitted) * 100)

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="What do learners achieve?"
        answer={
          read(certificatesIssued) === null || read(capstonesSubmitted) === null
            ? null
            : `Learners earned ${pluralize(certificatesIssued, 'certificate')} and sent in ${pluralize(capstonesSubmitted, 'capstone')} ${range.during}.`
        }
        note={`Counted: ${range.dates}. Test certificates are left out.`}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard title="Certificates issued" value={read(certificatesIssued)} subtitle={`Test certificates left out, ${range.window}`} icon={Award} />
        <AdminKpiCard title="Capstones sent in" value={read(capstonesSubmitted)} subtitle={`Drafts left out, ${range.window}`} icon={FolderOpen} />
        <AdminKpiCard title="Badges earned" value={read(data.badgesAwarded)} subtitle={`By all learners, ${range.window}`} icon={Medal} />
        <AdminKpiCard title="Public portfolios" value={read(data.publicPortfolios)} subtitle="Learners who share theirs now" icon={Globe} />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <AdminSection title="Certificates per day" description="Test certificates are left out." icon={Award}>
          {certificateSeries.some((day) => day.count > 0) ? (
            <TimeSeriesChart
              points={certificateSeries}
              series={[{ key: 'count', label: 'Certificates', color: CHART_ACCENT }]}
              kind="bar"
              unit="Certificates per day"
            />
          ) : (
            <EmptyPeriod
              icon={Award}
              none="No certificates were issued in this period"
              unread="The certificates could not be loaded"
              read={read}
            />
          )}
        </AdminSection>

        <AdminSection
          title="Capstone reviews"
          description={`Capstones sent in, ${range.dates}. Older ones can be waiting too.`}
          icon={FolderOpen}
          actions={
            <Link href="/admin/moderation?tab=capstones" className={adminButtonClass({ size: 'sm' })}>
              Open the queue
            </Link>
          }
        >
          {capstonesSubmitted === 0 ? (
            <EmptyPeriod
              icon={FolderOpen}
              none="No capstones were sent in during this period"
              unread="The capstones could not be loaded"
              read={read}
            />
          ) : (
            <BarList
              label="Capstone reviews"
              rows={[
                { key: 'reviewed', label: 'Reviewed', value: pluralize(capstonesReviewed, 'capstone'), note: `${share(capstonesReviewed)}%`, length: share(capstonesReviewed) },
                { key: 'waiting', label: 'Waiting for a review', value: pluralize(waiting, 'capstone'), note: `${share(waiting)}%`, length: share(waiting) },
              ]}
            />
          )}
        </AdminSection>
      </div>
    </div>
  )
}
