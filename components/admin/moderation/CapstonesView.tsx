'use client'

import React, { useRef } from 'react'
import { ExternalLink } from 'lucide-react'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { CapstoneReviewDrawer } from '@/components/admin/moderation/CapstoneReviewDrawer'
import type { OpenCapstone } from '@/components/admin/moderation/ModerationWorkspace'
import { capstoneStatus, capstoneWait } from '@/components/admin/moderation/moderation-status'
import type { AdminCapstoneListRow } from '@/lib/admin/achievements-aggregation'
import { formatDate, formatNumber } from '@/lib/admin/format'
import { learnerUrl } from '@/lib/learner-url'

interface CapstonesViewProps {
  /** One page, the longest wait first. Null when the list could not be read. */
  capstones: AdminCapstoneListRow[] | null
  status: string
  /** The capstone in the address, which the server may still be reading. */
  openId: string | null
  open: OpenCapstone
  onOpen: (id: string) => void
  onNext: (id: string) => void
  onClose: () => void
  isLoading: boolean
  refresh: () => void
}

const COLUMNS: Column<AdminCapstoneListRow>[] = [
  {
    header: 'Capstone',
    cell: (c) => (
      <div className="min-w-0 max-w-sm [overflow-wrap:anywhere]">
        <p className="font-semibold text-admin-fg">{c.capstoneTitle}</p>
        <p className="text-xs text-admin-fg-muted">{c.moduleTitle}</p>
      </div>
    ),
  },
  { header: 'Learner', cell: (c) => <span className="text-admin-fg">{c.learnerName}</span> },
  {
    header: 'Status',
    cell: (c) => <AdminStatusBadge status={c.status} {...capstoneStatus(c)} />,
  },
  {
    header: 'Sent',
    className: 'whitespace-nowrap tabular-nums',
    cell: (c) =>
      c.status === 'draft' ? (
        <span className="text-admin-fg-muted">Not sent yet</span>
      ) : (
        <>
          {formatDate(c.submittedAt)}
          <p className="text-admin-fg-muted">{capstoneWait(c)}</p>
        </>
      ),
  },
  {
    header: 'Words',
    className: 'tabular-nums',
    cell: (c) => formatNumber(c.wordCount),
  },
]

/** Shown only when the page has a capstone that anyone can open. */
const PUBLIC_PAGE: Column<AdminCapstoneListRow> = {
  header: 'Public page',
  cell: (c) =>
    c.publicPath ? (
      <a
        href={learnerUrl(c.publicPath)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Public page of ${c.learnerName}’s capstone, opens in a new tab`}
        className={adminButtonClass({ size: 'sm' })}
      >
        <ExternalLink aria-hidden="true" className="size-3.5" />
        Open
      </a>
    ) : (
      <span className="text-admin-fg-muted">None</span>
    ),
}

/** The capstone to review after this one: the next in the list that waits, or the first. */
function nextWaiting(capstones: AdminCapstoneListRow[], currentId: string | null): AdminCapstoneListRow | null {
  const waits = (c: AdminCapstoneListRow) => c.status === 'submitted' && c.id !== currentId
  const position = capstones.findIndex((c) => c.id === currentId)
  return capstones.slice(position + 1).find(waits) ?? capstones.find(waits) ?? null
}

export function CapstonesView({
  capstones,
  status,
  openId,
  open,
  onOpen,
  onNext,
  onClose,
  isLoading,
  refresh,
}: CapstonesViewProps) {
  const next = nextWaiting(capstones ?? [], openId)
  // The sidebar count is only read again by a refresh, which would slow down every step.
  const hasDecided = useRef(false)

  const decided = () => {
    hasDecided.current = true
    if (next) onNext(next.id)
    else refresh()
  }
  const close = () => {
    onClose()
    if (hasDecided.current) refresh()
    hasDecided.current = false
  }

  return (
    <>
      {capstones && (
        <AdminDataTable
          columns={capstones.some((c) => c.publicPath) ? [...COLUMNS, PUBLIC_PAGE] : COLUMNS}
          data={capstones}
          keyExtractor={(c) => c.id}
          label="Capstones"
          loading={isLoading}
          onRowClick={(c) => onOpen(c.id)}
          rowAriaLabel={(c) => `Open ${c.learnerName}’s capstone`}
          emptyTitle={status === 'submitted' ? 'Nothing is waiting for review' : 'No capstones here'}
          emptyDescription={
            status === 'submitted' ? 'New capstones appear here first.' : 'Choose another status to see more.'
          }
        />
      )}
      <CapstoneReviewDrawer
        capstoneId={openId}
        opened={open}
        next={next && { learnerName: next.learnerName, open: () => onNext(next.id) }}
        onClose={close}
        onDecided={decided}
        refresh={refresh}
      />
    </>
  )
}
