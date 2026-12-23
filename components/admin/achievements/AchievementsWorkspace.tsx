import React from 'react'
import Link from 'next/link'
import { ArrowRight, Award, FileBadge, FolderCheck, Medal, UserCircle } from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import type { AdminAchievementsOverviewKpis } from '@/lib/admin/achievements-aggregation'
import { formatNumber } from '@/lib/admin/format'

interface AchievementsWorkspaceProps {
  kpis: AdminAchievementsOverviewKpis
  loadFailed: boolean
}

const AREAS = [
  {
    href: '/admin/achievements/badges',
    title: 'Badges',
    description: 'What each badge is for, and who earned it.',
    icon: Medal,
  },
  {
    href: '/admin/achievements/certificates',
    title: 'Certificates',
    description: 'Every certificate, with its public verification page.',
    icon: FileBadge,
  },
  {
    href: '/admin/moderation?tab=capstones',
    title: 'Capstones',
    description: 'Read what learners sent, score it and publish it.',
    icon: FolderCheck,
  },
  {
    href: '/admin/moderation?tab=portfolios',
    title: 'Portfolios',
    description: 'People with a public portfolio, and who has the Fellow title.',
    icon: UserCircle,
  },
]

export function AchievementsWorkspace({ kpis, loadFailed }: AchievementsWorkspaceProps) {
  return (
    <AdminPageShell
      title="Achievements"
      description="What learners have earned so far."
      icon={Award}
      kpis={
        <>
          <AdminKpiCard title="Badges" value={kpis.badgesDefined} subtitle="Different badges to earn" icon={Medal} />
          <AdminKpiCard
            title="Badges earned"
            value={loadFailed ? null : kpis.badgesAwarded}
            subtitle="By all learners, since launch"
            icon={Award}
          />
          <AdminKpiCard
            title="Certificates issued"
            value={loadFailed ? null : kpis.certificatesIssued}
            subtitle={`Since launch, ${formatNumber(kpis.certificatesThisMonth)} this month`}
            icon={FileBadge}
          />
          <AdminKpiCard
            title="Capstones to review"
            value={loadFailed ? null : kpis.pendingCapstones}
            subtitle="Waiting for a decision"
            icon={FolderCheck}
          />
        </>
      }
    >
      {loadFailed && <AdminLoadWarning message="Some of these numbers could not be loaded" />}

      <nav aria-label="Achievements" className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {AREAS.map(({ href, title, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group flex items-center gap-4 rounded-xl border border-admin-border bg-admin-surface p-5 shadow-card transition-colors hover:border-admin-border-strong hover:bg-admin-surface-raised"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0 text-admin-accent" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="text-sm font-semibold text-admin-fg">{title}</h2>
              <p className="text-xs leading-relaxed text-admin-fg-muted">{description}</p>
            </div>
            <ArrowRight
              aria-hidden="true"
              className="size-4 shrink-0 text-admin-fg-subtle transition-colors group-hover:text-admin-accent"
            />
          </Link>
        ))}
      </nav>
    </AdminPageShell>
  )
}
