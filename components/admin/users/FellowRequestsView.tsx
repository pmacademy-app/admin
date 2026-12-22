'use client'

import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { FELLOW_REQUEST_STATUS, statusText } from '@/components/admin/moderation/moderation-status'
import { PersonCell } from '@/components/admin/moderation/PersonCell'
import { useRowAction } from '@/components/admin/moderation/use-row-action'
import { FellowDeclineDialog } from '@/components/admin/users/FellowDeclineDialog'
import { FellowRequestHistory } from '@/components/admin/users/FellowRequestHistory'
import { apiPatch } from '@/lib/api/client'
import type { AdminFellowRequestItem } from '@/lib/admin/fellow-request-service'
import { formatDate } from '@/lib/admin/format'
import { learnerUrl } from '@/lib/learner-url'

interface FellowRequestsViewProps {
  requests: AdminFellowRequestItem[]
  status: string
  isLoading: boolean
  refresh: () => void
}

/** What stands in the way of a yes, in words. */
function Readiness({ request }: { request: AdminFellowRequestItem }) {
  const { readinessCompletedCount: done, readinessTotalCount: all, isEligible, isPortfolioPublic } = request
  return (
    <div className="space-y-0.5">
      <p className="tabular-nums text-admin-fg">
        {done} of {all} requirements
      </p>
      {!isPortfolioPublic && <p className="text-admin-warning">Portfolio is private</p>}
      {isPortfolioPublic && !isEligible && <p className="text-admin-warning">No longer meets them all</p>}
    </div>
  )
}

const COLUMNS: Column<AdminFellowRequestItem>[] = [
  {
    header: 'Person',
    cell: (item) => (
      <PersonCell
        userId={item.userId}
        name={item.userName}
        detail={item.email ?? (item.username ? `@${item.username}` : null)}
      />
    ),
  },
  { header: 'Ready', cell: (item) => <Readiness request={item} /> },
  {
    header: 'Status',
    cell: (item) => (
      <div className="max-w-64 space-y-1">
        <AdminStatusBadge status={item.status} {...statusText(FELLOW_REQUEST_STATUS, item.status)} />
        {item.rejectionReason && (
          <p className="text-admin-fg-muted [overflow-wrap:anywhere]">Reason: {item.rejectionReason}</p>
        )}
      </div>
    ),
  },
  {
    header: 'Asked',
    className: 'tabular-nums',
    cell: (item) => (
      <>
        <span className="whitespace-nowrap">{formatDate(item.requestedAt)}</span>
        <FellowRequestHistory history={item.history} currentRequestId={item.id} />
      </>
    ),
  },
]

export function FellowRequestsView({ requests, status, isLoading, refresh }: FellowRequestsViewProps) {
  const { busyId, run } = useRowAction(refresh)
  const [declining, setDeclining] = useState<AdminFellowRequestItem | null>(null)

  const approve = (item: AdminFellowRequestItem) =>
    run(
      item.id,
      apiPatch(`/api/admin/fellow-requests/${item.id}`, { decision: 'approved' }),
      `${item.userName} is now a Fellow`
    )

  const decline = (item: AdminFellowRequestItem, reason: string) =>
    run(
      item.id,
      apiPatch(`/api/admin/fellow-requests/${item.id}`, {
        decision: 'rejected',
        rejectionReason: reason || undefined,
      }),
      `Declined. ${item.userName} is told.`
    )

  return (
    <>
      <AdminDataTable
        columns={COLUMNS}
        data={requests}
        keyExtractor={(item) => item.id}
        label="Fellow requests"
        loading={isLoading}
        rowActions={(item) => (
          <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
            {item.username && item.isPortfolioPublic && (
              <a
                href={learnerUrl(`/p/${encodeURIComponent(item.username)}`)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Portfolio of ${item.userName}, opens in a new tab`}
                className={adminButtonClass({ size: 'sm', variant: 'ghost' })}
              >
                <ExternalLink aria-hidden="true" className="size-3.5" />
                Portfolio
              </a>
            )}
            {item.status === 'pending' && (
              <>
                <AdminButton
                  size="sm"
                  // The title shows on the public portfolio, so the server refuses without one.
                  disabled={!item.isPortfolioPublic || busyId === item.id || isLoading}
                  onClick={() => approve(item)}
                >
                  Approve
                </AdminButton>
                <AdminButton
                  size="sm"
                  variant="ghost"
                  disabled={busyId === item.id || isLoading}
                  onClick={() => setDeclining(item)}
                >
                  Decline
                </AdminButton>
              </>
            )}
          </div>
        )}
        emptyTitle={status === 'pending' ? 'No request is waiting' : 'No requests here'}
        emptyDescription={
          status === 'pending'
            ? 'Learners who meet the requirements can ask for the title. Their requests appear here.'
            : 'Choose another status to see more.'
        }
      />
      <FellowDeclineDialog request={declining} onClose={() => setDeclining(null)} onDecline={decline} />
    </>
  )
}
