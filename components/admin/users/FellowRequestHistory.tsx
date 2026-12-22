'use client'

import React, { useId, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import type { FellowHistoryEvent } from '@/lib/admin/fellow-request-service'
import { formatDate } from '@/lib/admin/format'

interface FellowRequestHistoryProps {
  /** The learner's Fellow history, oldest first (AdminFellowRequestItem.history). */
  history: FellowHistoryEvent[] | undefined
  /** The queue row's own request id; its `request` event is marked as the current one. */
  currentRequestId: string
}

/** Admin Fellow UI says "declined" for a rejected request. */
const REQUEST_STATUS_LABEL: Record<string, string> = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'declined',
}

function describe(event: FellowHistoryEvent, currentRequestId: string): { label: string; detail: string | null } {
  switch (event.kind) {
    case 'request': {
      const parts: string[] = []
      if (event.reviewedAt) parts.push(`reviewed ${formatDate(event.reviewedAt)}`)
      if (event.rejectionReason) parts.push(`reason: ${event.rejectionReason}`)
      const current = event.requestId === currentRequestId ? ' (this request)' : ''
      return { label: `Request ${REQUEST_STATUS_LABEL[event.status] ?? event.status}${current}`, detail: parts.length ? parts.join(' · ') : null }
    }
    case 'admin_grant':
      return { label: 'Title given by an admin', detail: event.adminEmail }
    case 'admin_revoke':
      return { label: 'Title removed by an admin', detail: event.adminEmail }
    case 'celebration':
      return { label: 'Congratulations sent', detail: event.seen ? 'seen' : 'not seen yet' }
  }
}

function eventKey(event: FellowHistoryEvent, index: number): string {
  return event.kind === 'request' ? `request-${event.requestId}` : `${event.kind}-${event.at}-${index}`
}

/**
 * Collapsible Fellow history for one learner: every request, admin grants and removals, and the
 * Fellow celebration. Closed at first to keep rows short.
 */
export function FellowRequestHistory({ history, currentRequestId }: FellowRequestHistoryProps) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const events = history ?? []

  if (events.length === 0) return null

  return (
    <div className="mt-1">
      <AdminButton
        variant="ghost"
        size="sm"
        icon={open ? ChevronDown : ChevronRight}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className="-ml-2 h-7 px-2"
      >
        History ({events.length})
      </AdminButton>
      {open && (
        <div id={listId} className="mt-1 max-w-[260px]">
          <ol className="space-y-1 border-l border-admin-border pl-2">
            {events.map((event, i) => {
              const { label, detail } = describe(event, currentRequestId)
              return (
                <li key={eventKey(event, i)} className="text-xs leading-snug">
                  <time dateTime={event.at} className="tabular-nums text-admin-fg-muted">
                    {formatDate(event.at)}
                  </time>{' '}
                  <span className="text-admin-fg">{label}</span>
                  {detail && <span className="block text-admin-fg-muted break-words">{detail}</span>}
                </li>
              )
            })}
          </ol>
          <p className="mt-1 text-xs text-admin-fg-muted">Congratulations older than 45 days may be missing.</p>
        </div>
      )}
    </div>
  )
}
