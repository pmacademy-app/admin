import React from 'react'
import { Award, FileCheck2, UserX } from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import type { AdminPortfolioCounts } from '@/lib/admin/moderation-service'

/** Who is in the portfolio list and who is not. The search and the status do not change these. */
export function PortfolioKpis({ counts, totalUsers }: { counts: AdminPortfolioCounts; totalUsers: number | null }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <AdminKpiCard title="To check" value={counts.pending} subtitle="Public portfolio, not a Fellow" icon={FileCheck2} />
      <AdminKpiCard title="Fellows" value={counts.verified} subtitle="Public portfolio with the title" icon={Award} />
      <AdminKpiCard
        title="No public portfolio"
        value={totalUsers === null ? null : Math.max(0, totalUsers - counts.all)}
        subtitle="Not listed, nothing to check yet"
        icon={UserX}
      />
    </div>
  )
}
