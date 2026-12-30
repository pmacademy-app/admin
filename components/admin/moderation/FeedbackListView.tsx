'use client'

import React, { useRef, useState } from 'react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { FeedbackDrawer } from '@/components/admin/moderation/FeedbackDrawer'
import { FeedbackLesson, noCommentText } from '@/components/admin/moderation/FeedbackLesson'
import {
  EMAIL_UNKNOWN,
  FEEDBACK_STATUS,
  feedbackSource,
  NAME_UNKNOWN,
  statusText,
} from '@/components/admin/moderation/moderation-status'
import { useRowAction } from '@/components/admin/moderation/use-row-action'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { BulkBar, RowCheckbox, useBulkRequest, useSelection } from '@/components/admin/ui/BulkBar'
import { apiPatch } from '@/lib/api/client'
import type { FeedbackLessonRef } from '@/lib/admin/feedback-service'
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
  lesson?: FeedbackLessonRef | null
  tags?: string[]
  pagePath?: string | null
}

interface FeedbackListViewProps {
  feedback: AdminFeedbackItem[]
  status: string
  isLoading: boolean
  refresh: () => void
  /** The page of the list shown. */
  page?: number
  /** There are other pages. */
  isPaged?: boolean
}

/** Who sent it, in one line. Feedback stays when its sender signs out or deletes the account. */
export function feedbackSender({ userId, userExists, authorEmail, authorLookupFailed }: AdminFeedbackItem): string {
  if (authorLookupFailed) return EMAIL_UNKNOWN
  if (!userId) return 'Not signed in'
  return userExists ? (authorEmail ?? 'No email') : 'Deleted account'
}

export function FeedbackListView({ feedback, status, isLoading, refresh, page = 1, isPaged }: FeedbackListViewProps) {
  const { busyId, run } = useRowAction(refresh)
  const { toast } = useAdminToast()
  const ids = feedback.map((item) => item.id)
  const selection = useSelection(`${status} ${page}`, ids)
  const bulk = useBulkRequest()
  const [bulkStatus, setBulkStatus] = useState('')
  /** Decided since this list was read: the rows can still show the old status. */
  const decided = useRef<{ list: AdminFeedbackItem[]; ids: Set<string> }>({ list: feedback, ids: new Set() })
  // Kept as it was opened: changing its status can take it out of the list behind the drawer.
  const [open, setOpen] = useState<AdminFeedbackItem | null>(null)

  /** The next in the list that still needs work: below this one first, then above. */
  const nextAfter = (current: AdminFeedbackItem) => {
    if (decided.current.list !== feedback) decided.current = { list: feedback, ids: new Set() }
    const at = ids.indexOf(current.id)
    const needsWork = status === 'all' ? 'new' : status
    return (
      [...feedback.slice(at + 1), ...feedback.slice(0, Math.max(at, 0))].find(
        (item) => item.id !== current.id && item.status === needsWork && !decided.current.ids.has(item.id)
      ) ?? null
    )
  }

  const applyToSelected = async () => {
    const chosen = feedback.filter((item) => selection.selected.includes(item.id))
    const items = chosen
      .filter((item) => item.status !== bulkStatus)
      .map((item) => ({ id: item.id, expectedStatus: item.status }))
    if (items.length === 0) {
      toast(`Those are already ${statusText(FEEDBACK_STATUS, bulkStatus).label.toLowerCase()}.`, 'info')
      return selection.set([])
    }
    const answer = await bulk.send('/api/admin/feedback/bulk', { action: 'update_status', status: bulkStatus, items })
    if (!answer) return
    const unchanged = [...answer.left, ...answer.failed]
    selection.drop(chosen.map((item) => item.id).filter((id) => !unchanged.includes(id)))
    refresh()
  }

  const setStatus = async (item: AdminFeedbackItem, next: string) => {
    // Putting one back to new is not finishing it, and the finished lists hold no work, so it stays open.
    const stays = next === 'new' || status === 'resolved' || status === 'dismissed'
    const following = stays ? null : nextAfter(item)
    const isLast = !stays && !following
    const done = `Marked as ${statusText(FEEDBACK_STATUS, next).label.toLowerCase()}`
    const result = await run(
      item.id,
      apiPatch(`/api/admin/feedback/${item.id}`, {
        action: 'update_status',
        status: next,
        // The server refuses when another admin has changed it since.
        expectedStatus: item.status,
      }),
      isLast ? `${done}. That was the last one${isPaged ? ' on this page' : ''}.` : done
    )
    const showStatus = (now: string) =>
      setOpen((shown) => (shown?.id === item.id ? { ...shown, status: now } : shown))
    if (result.ok) {
      if (stays) return showStatus(next)
      decided.current.ids.add(item.id)
      // Not when the drawer was closed or moved on while this was being saved.
      return setOpen((shown) => (shown?.id === item.id ? following : shown))
    }
    if (result.error.status === 404) return setOpen(null)
    const now = result.error.extra?.current as { status: string } | undefined
    if (now) showStatus(now.status)
  }

  const columns: Column<AdminFeedbackItem>[] = [
    {
      header: 'From',
      cell: (item) => (
        <div className="flex min-w-0 max-w-56 items-start gap-2.5">
          <RowCheckbox
            checked={selection.selected.includes(item.id)}
            onChange={() => selection.toggle(item.id)}
            label={`Select feedback from ${item.authorName}`}
          />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p className="font-semibold text-admin-fg">{item.authorLookupFailed ? NAME_UNKNOWN : item.authorName}</p>
            <p className="text-xs text-admin-fg-muted">{feedbackSender(item)}</p>
          </div>
        </div>
      ),
    },
    {
      header: 'Feedback',
      cell: (item) =>
        item.content ? (
          <p className="line-clamp-2 max-w-md text-admin-fg">{item.content}</p>
        ) : (
          <p className="text-admin-fg-muted">{noCommentText(item.rating)}</p>
        ),
    },
    {
      header: 'About',
      cell: (item) => (
        <div className="max-w-64">
          {humanizeKey(item.category)}
          <p className="text-admin-fg-muted">{feedbackSource(item.sourceEvent)}</p>
          <FeedbackLesson item={item} />
        </div>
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
      <BulkBar
        total={ids.length}
        count={selection.selected.length}
        onToggleAll={() => selection.set(selection.selected.length === ids.length ? [] : ids)}
      >
        <AdminSelect
          controlSize="sm"
          aria-label="Status for the selected"
          value={bulkStatus}
          onChange={(event) => setBulkStatus(event.target.value)}
          className="w-44"
        >
          <option value="">Choose a status</option>
          {Object.entries(FEEDBACK_STATUS).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </AdminSelect>
        <AdminButton
          size="sm"
          busy={bulk.busy}
          disabled={!bulkStatus || busyId !== null || isLoading}
          onClick={() => void applyToSelected()}
        >
          Apply to {selection.selected.length} selected
        </AdminButton>
      </BulkBar>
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
