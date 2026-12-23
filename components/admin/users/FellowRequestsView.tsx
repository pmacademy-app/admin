'use client'

import React, { useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { FELLOW_REQUEST_STATUS, NAME_UNKNOWN, statusText } from '@/components/admin/moderation/moderation-status'
import { PersonCell } from '@/components/admin/moderation/PersonCell'
import { isOutOfDate, useRowAction } from '@/components/admin/moderation/use-row-action'
import { FellowDeclineDialog } from '@/components/admin/users/FellowDeclineDialog'
import { FellowRequestHistory } from '@/components/admin/users/FellowRequestHistory'
import { FellowApproveDialog } from '@/components/admin/users/FellowTitleDialog'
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

/** What could not be read about someone, as one sentence. Null when all of it is known. */
function unknownText(request: AdminFellowRequestItem): string | null {
  const unknown = [
    request.readinessCompletedCount === null && 'requirements',
    request.isPortfolioPublic === null && 'portfolio',
    request.isFellow === null && 'Fellow title',
  ].filter((name) => name !== false)
  if (unknown.length === 0) return null
  const names = unknown.join(', ').replace(/, ([^,]*)$/, ' and $1')
  return `${names.charAt(0).toUpperCase()}${names.slice(1)} could not be checked`
}

/** What stands in the way of a yes, in words. */
function Readiness({ request }: { request: AdminFellowRequestItem }) {
  const { readinessCompletedCount: done, readinessTotalCount: all, isEligible, isPortfolioPublic } = request
  const unknown = unknownText(request)
  return (
    <div className="max-w-56 space-y-0.5">
      {done !== null && (
        <p className="tabular-nums text-admin-fg">
          {done} of {all} requirements
        </p>
      )}
      {isPortfolioPublic === false && <p className="text-admin-warning">Portfolio is private</p>}
      {isPortfolioPublic && isEligible === false && <p className="text-admin-warning">No longer meets them all</p>}
      {unknown && <p className="text-admin-fg-muted">{unknown}</p>}
    </div>
  )
}

const COLUMNS: Column<AdminFellowRequestItem>[] = [
  {
    header: 'Person',
    cell: (item) => (
      <PersonCell
        userId={item.userId}
        // The person and their portfolio setting come from one read.
        name={item.isPortfolioPublic === null ? NAME_UNKNOWN : item.userName}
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
        {item.status === 'pending' && item.isFellow && (
          <p className="font-medium text-admin-fg">Already a Fellow</p>
        )}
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
  const [approving, setApproving] = useState<AdminFellowRequestItem | null>(null)
  const [declining, setDeclining] = useState<AdminFellowRequestItem | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  /** The pressed button leaves with its request, so the keyboard goes to the top of the list. */
  const isDecided = useRef(false)
  const finalFocus = () => (isDecided.current ? headingRef.current : null)

  const ask = (open: (item: AdminFellowRequestItem) => void, item: AdminFellowRequestItem) => {
    isDecided.current = false
    open(item)
  }

  const decide = async (item: AdminFellowRequestItem, body: object, success: string) => {
    const result = await run(item.id, apiPatch(`/api/admin/fellow-requests/${item.id}`, body), success)
    isDecided.current = result.ok || isOutOfDate(result)
    return result
  }

  const approve = (item: AdminFellowRequestItem) =>
    decide(
      item,
      { decision: 'approved' },
      item.isFellow ? `The request is closed. ${item.userName} was a Fellow already.` : `${item.userName} is now a Fellow`
    )

  const decline = (item: AdminFellowRequestItem, reason: string) =>
    decide(
      item,
      { decision: 'rejected', rejectionReason: reason || undefined },
      `Declined. ${item.userName} is told.`
    )

  return (
    <>
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        Fellow requests
      </h2>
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
                  // It closes the request of someone who has the title already either way.
                  disabled={
                    (item.isPortfolioPublic === false && !item.isFellow) || busyId === item.id || isLoading
                  }
                  onClick={() => ask(setApproving, item)}
                >
                  Approve
                </AdminButton>
                {/* They would be told no while the title stays on their portfolio. */}
                {!item.isFellow && (
                  <AdminButton
                    size="sm"
                    variant="ghost"
                    disabled={busyId === item.id || isLoading}
                    onClick={() => ask(setDeclining, item)}
                  >
                    Decline
                  </AdminButton>
                )}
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
      <FellowApproveDialog request={approving} onClose={() => setApproving(null)} finalFocus={finalFocus} onApprove={approve} />
      <FellowDeclineDialog request={declining} onClose={() => setDeclining(null)} finalFocus={finalFocus} onDecline={decline} />
    </>
  )
}
