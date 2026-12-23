'use client'

import React, { useState } from 'react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { FeedbackDrawer } from '@/components/admin/moderation/FeedbackDrawer'
import {
  EMAIL_UNKNOWN,
  FEEDBACK_STATUS,
  feedbackSource,
  NAME_UNKNOWN,
  statusText,
} from '@/components/admin/moderation/moderation-status'
import { useRowAction } from '@/components/admin/moderation/use-row-action'
import { apiPatch } from '@/lib/api/client'
import { formatDate, humanizeKey } from '@/lib/admin/format'

export interface AdminFeedbackItem {
  id: string
  userId: string | null
  authorName: string
  authorEmail: string | null
  userExists: boolean
  /** The sender could not be read, so the name, email and `userExists` above say nothing. */
  authorLookupFailed?: boolean
  category: string
  sourceEvent: string
  content: string
  rating: number | null
  status: string
  createdAt: string
}

interface FeedbackListViewProps {
  feedback: AdminFeedbackItem[]
  status: string
  isLoading: boolean
  refresh: () => void
}

/** Who sent it, in one line. Feedback stays when its sender signs out or deletes the account. */
export function feedbackSender({ userId, userExists, authorEmail, authorLookupFailed }: AdminFeedbackItem): string {
  if (authorLookupFailed) return EMAIL_UNKNOWN
  if (!userId) return 'Not signed in'
  return userExists ? (authorEmail ?? 'No email') : 'Deleted account'
}

export function FeedbackListView({ feedback, status, isLoading, refresh }: FeedbackListViewProps) {
  const { busyId, run } = useRowAction(refresh)
  // Kept as it was opened: changing its status can take it out of the list behind the drawer.
  const [open, setOpen] = useState<AdminFeedbackItem | null>(null)

  const setStatus = async (item: AdminFeedbackItem, next: string) => {
    const result = await run(
      item.id,
      apiPatch(`/api/admin/feedback/${item.id}`, {
        action: 'update_status',
        status: next,
        // The server refuses when another admin has changed it since.
        expectedStatus: item.status,
      }),
      `Marked as ${statusText(FEEDBACK_STATUS, next).label.toLowerCase()}`
    )
    const showStatus = (now: string) =>
      setOpen((shown) => (shown?.id === item.id ? { ...shown, status: now } : shown))
    if (result.ok) return showStatus(next)
    if (result.error.status === 404) return setOpen(null)
    const now = result.error.extra?.current as { status: string } | undefined
    if (now) showStatus(now.status)
  }

  const columns: Column<AdminFeedbackItem>[] = [
    {
      header: 'From',
      cell: (item) => (
        <div className="min-w-0 max-w-56 [overflow-wrap:anywhere]">
          <p className="font-semibold text-admin-fg">{item.authorLookupFailed ? NAME_UNKNOWN : item.authorName}</p>
          <p className="text-xs text-admin-fg-muted">{feedbackSender(item)}</p>
        </div>
      ),
    },
    {
      header: 'Feedback',
      cell: (item) => <p className="line-clamp-2 max-w-md text-admin-fg">{item.content}</p>,
    },
    {
      header: 'About',
      cell: (item) => (
        <>
          {humanizeKey(item.category)}
          <p className="text-admin-fg-muted">{feedbackSource(item.sourceEvent)}</p>
        </>
      ),
    },
    {
      header: 'Rating',
      className: 'whitespace-nowrap tabular-nums',
      cell: (item) =>
        item.rating === null ? <span className="text-admin-fg-muted">None</span> : `${item.rating} of 5`,
    },
    {
      header: 'Status',
      cell: (item) => <AdminStatusBadge status={item.status} {...statusText(FEEDBACK_STATUS, item.status)} />,
    },
    {
      header: 'Sent',
      className: 'whitespace-nowrap tabular-nums',
      cell: (item) => formatDate(item.createdAt),
    },
  ]

  return (
    <>
      <AdminDataTable
        columns={columns}
        data={feedback}
        keyExtractor={(item) => item.id}
        label="Feedback"
        loading={isLoading}
        onRowClick={setOpen}
        rowAriaLabel={(item) => `Open feedback from ${item.authorName}`}
        emptyTitle={status === 'new' ? 'No new feedback' : 'No feedback here'}
        emptyDescription={
          status === 'new' ? 'What learners write appears here first.' : 'Choose another status to see more.'
        }
      />
      <FeedbackDrawer
        item={open}
        isSaving={open !== null && busyId === open.id}
        onSetStatus={setStatus}
        onClose={() => setOpen(null)}
      />
    </>
  )
}
