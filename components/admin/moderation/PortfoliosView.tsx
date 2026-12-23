'use client'

import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { AdminAvatar } from '@/components/admin/ui/AdminAvatar'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { PersonCell } from '@/components/admin/moderation/PersonCell'
import { FellowTitleDialog, type FellowCandidate } from '@/components/admin/users/FellowTitleDialog'
import { EMPTY_VALUE, formatNumber } from '@/lib/admin/format'
import type { ModerationPortfolioRow } from '@/lib/admin/moderation-service'
import { learnerUrl } from '@/lib/learner-url'

interface PortfoliosViewProps {
  portfolios: ModerationPortfolioRow[]
  status: string
  isSearching: boolean
  isLoading: boolean
  refresh: () => void
}

const EMPTY_TEXT: Record<string, { title: string; description: string }> = {
  pending: {
    title: 'No portfolio to check',
    description: 'New public portfolios appear here until their owner is a Fellow.',
  },
  verified: { title: 'No Fellows yet', description: 'People you make a Fellow appear here.' },
  all: { title: 'No public portfolios yet', description: 'A portfolio appears here once its owner makes it public.' },
}

const COLUMNS: Column<ModerationPortfolioRow>[] = [
  {
    header: 'Person',
    cell: (p) => (
      <div className="flex min-w-0 items-center gap-3">
        <AdminAvatar name={p.learnerName} src={p.avatarUrl} size="sm" />
        <PersonCell userId={p.userId} name={p.learnerName} detail={p.username ? `@${p.username}` : p.email} />
      </div>
    ),
  },
  {
    header: 'About them',
    cell: (p) =>
      p.bio ? (
        <p className="line-clamp-2 max-w-md text-admin-fg-muted">{p.bio}</p>
      ) : (
        <span className="text-admin-fg-muted">Nothing written</span>
      ),
  },
  {
    header: 'Capstones',
    className: 'tabular-nums',
    cell: (p) =>
      p.capstoneCountFailed ? (
        <>
          {EMPTY_VALUE}
          <p className="text-admin-fg-muted">Could not be counted</p>
        </>
      ) : (
        formatNumber(p.capstoneCount)
      ),
  },
  {
    header: 'Title',
    cell: (p) => (
      <AdminStatusBadge
        status={p.isFellow ? 'approved' : 'neutral'}
        label={p.isFellow ? 'Fellow' : 'Not a Fellow'}
      />
    ),
  },
]

export function PortfoliosView({
  portfolios,
  status,
  isSearching,
  isLoading,
  refresh,
}: PortfoliosViewProps) {
  const [changing, setChanging] = useState<FellowCandidate | null>(null)

  return (
    <>
      <AdminDataTable
        columns={COLUMNS}
        data={portfolios}
        keyExtractor={(p) => p.userId}
        label="Public portfolios"
        loading={isLoading}
        rowActions={(p) => (
          <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
            {p.username && (
              <a
                href={learnerUrl(`/p/${encodeURIComponent(p.username)}`)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Portfolio of ${p.learnerName}, opens in a new tab`}
                className={adminButtonClass({ size: 'sm' })}
              >
                <ExternalLink aria-hidden="true" className="size-3.5" />
                Portfolio
              </a>
            )}
            <AdminButton
              size="sm"
              variant={p.isFellow ? 'ghost' : 'secondary'}
              disabled={isLoading}
              onClick={() => setChanging({ userId: p.userId, name: p.learnerName, isFellow: p.isFellow })}
            >
              {p.isFellow ? 'Remove title' : 'Make Fellow'}
            </AdminButton>
          </div>
        )}
        emptyTitle={isSearching ? 'Nobody matches' : EMPTY_TEXT[status].title}
        emptyDescription={isSearching ? 'Try a shorter search or another status.' : EMPTY_TEXT[status].description}
      />

      <FellowTitleDialog person={changing} onClose={() => setChanging(null)} onSaved={refresh} />
    </>
  )
}
