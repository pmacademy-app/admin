'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Pencil, XCircle } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { BulkBar, RowCheckbox, useBulkRequest, useSelection } from '@/components/admin/ui/BulkBar'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import {
  feedbackSource,
  NAME_UNKNOWN,
  statusText,
  TESTIMONIAL_STATUS,
  type StatusText,
} from '@/components/admin/moderation/moderation-status'
import { PersonCell } from '@/components/admin/moderation/PersonCell'
import { TestimonialEditDialog } from '@/components/admin/moderation/TestimonialEditDialog'
import { isOutOfDate, useRowAction } from '@/components/admin/moderation/use-row-action'
import { apiPatch } from '@/lib/api/client'
import type { TestimonialAction, TestimonialItem } from '@/lib/admin/feedback-service'
import { formatDate } from '@/lib/admin/format'

interface FeedbackModerationViewProps {
  testimonials: TestimonialItem[]
  status: string
  isLoading: boolean
  refresh: () => void
  /** The page of the list shown. */
  page?: number
}

const ON_THE_WEBSITE: StatusText = { label: 'On the website', tone: 'success' }

type Decision = Exclude<TestimonialAction, 'edit'>

const DECISION_LABEL: Record<Decision, string> = {
  publish: 'Publish',
  approve: 'Approve',
  unpublish: 'Take down',
  reject: 'Reject',
}

/** False when the website was not told. It then shows the old state until it reads again by itself. */
interface ChangeAnswer {
  learnerCachePurged?: boolean
}

function doneText(action: Decision, { authorName, isPublished }: TestimonialItem, answer: ChangeAnswer): string {
  const testimonial = `${authorName}’s testimonial is`
  const isStale = answer.learnerCachePurged === false
  const stillThere = 'The website can still show it for up to an hour.'
  switch (action) {
    case 'publish':
      return isStale
        ? `${testimonial} published. The website can take up to an hour to show it.`
        : `${testimonial} on the website`
    case 'approve':
      return `${testimonial} approved, not published`
    case 'unpublish':
      return isStale ? `${testimonial} taken down. ${stillThere}` : `${testimonial} off the website`
    case 'reject':
      if (!isPublished) return `${testimonial} rejected`
      return isStale ? `${testimonial} rejected. ${stillThere}` : `${testimonial} rejected and off the website`
  }
}

function decisionsFor({ status, isPublished }: TestimonialItem): Decision[] {
  if (isPublished) return ['unpublish', 'reject']
  if (status === 'approved') return ['publish', 'reject']
  return status === 'rejected' ? ['publish', 'approve'] : ['publish', 'approve', 'reject']
}

export function FeedbackModerationView({
  testimonials,
  status,
  isLoading,
  refresh,
  page = 1,
}: FeedbackModerationViewProps) {
  const { busyId, run } = useRowAction(refresh)
  const [editing, setEditing] = useState<TestimonialItem | null>(null)
  // For many at once only rejecting is offered, and only for those that wait: undoing an approval
  // or changing the website is a decision for each one.
  const rejectable = testimonials.filter((item) => item.status === 'pending' && !item.isPublished)
  const ids = rejectable.map((item) => item.id)
  const selection = useSelection(`${status} ${page}`, ids)
  const bulk = useBulkRequest()
  const listRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  /** The row decided on, to give the keyboard a place once the list is read again. */
  const decidedRow = useRef<{ list: TestimonialItem[]; id: string; index: number } | null>(null)

  useEffect(() => {
    const decided = decidedRow.current
    if (!decided || decided.list === testimonials || isLoading) return
    decidedRow.current = null
    // Only when the pressed button left and took the focus with it.
    if (document.activeElement && document.activeElement !== document.body) return
    // Its own row if it stayed, else the one that took its place.
    const next =
      testimonials.find((item) => item.id === decided.id) ??
      testimonials[Math.min(decided.index, testimonials.length - 1)]
    // The row is drawn twice, as a card and in the table, and only one of them can take focus.
    for (const actions of listRef.current?.querySelectorAll(`[data-row="${next?.id}"]`) ?? []) {
      actions.querySelector('button')?.focus()
      if (actions.contains(document.activeElement)) return
    }
    headingRef.current?.focus()
  }, [testimonials, isLoading])

  const rejectSelected = async () => {
    const items = rejectable
      .filter((item) => selection.selected.includes(item.id))
      .map((item) => ({ id: item.id, expectedStatus: item.status, expectedIsPublished: item.isPublished }))
    const answer = await bulk.send('/api/admin/feedback/bulk', { action: 'reject', items })
    if (!answer) return
    selection.drop(answer.changed)
    refresh()
  }

  /** The server refuses when the testimonial is no longer what is on screen. */
  const change = (item: TestimonialItem, body: { action: TestimonialAction; updatedContent?: string }) =>
    apiPatch<ChangeAnswer>(`/api/admin/feedback/${item.id}`, {
      ...body,
      expectedStatus: item.status,
      expectedIsPublished: item.isPublished,
    })

  const decide = async (item: TestimonialItem, action: Decision) => {
    const index = testimonials.findIndex((other) => other.id === item.id)
    const result = await run(item.id, change(item, { action }), (answer) => doneText(action, item, answer))
    if (result.ok || isOutOfDate(result)) decidedRow.current = { list: testimonials, id: item.id, index }
  }

  const saveText = async (item: TestimonialItem, updatedContent: string) => {
    const result = await run(item.id, change(item, { action: 'edit', updatedContent }), (answer) =>
      item.isPublished && answer.learnerCachePurged === false
        ? 'Testimonial saved. The website can show the old text for up to an hour.'
        : 'Testimonial saved'
    )
    // The text stays in the dialog, and saving again is a decision about how it stands now.
    if (!result.ok && result.error.status === 409) {
      setEditing((open) => open && { ...open, ...(result.error.extra?.current as Partial<TestimonialItem> | undefined) })
    }
    return result
  }

  const columns: Column<TestimonialItem>[] = [
    {
      header: 'Person',
      cell: (item) => (
        <div className="flex items-start gap-2.5">
          {ids.includes(item.id) && (
            <RowCheckbox
              checked={selection.selected.includes(item.id)}
              onChange={() => selection.toggle(item.id)}
              label={`Select testimonial from ${item.authorName}`}
            />
          )}
          <PersonCell
            userId={item.userId}
            name={item.authorLookupFailed ? NAME_UNKNOWN : item.authorName}
            detail={item.authorRole}
          />
        </div>
      ),
    },
    {
      header: 'Testimonial',
      cell: (item) => (
        <blockquote className="max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-admin-fg [overflow-wrap:anywhere]">
          {item.content}
        </blockquote>
      ),
    },
    {
      header: 'Status',
      cell: (item) => (
        <AdminStatusBadge
          status={item.status}
          {...(item.isPublished ? ON_THE_WEBSITE : statusText(TESTIMONIAL_STATUS, item.status))}
        />
      ),
    },
    {
      header: 'Sent',
      className: 'whitespace-nowrap tabular-nums',
      cell: (item) => (
        <>
          {formatDate(item.createdAt)}
          <p className="text-admin-fg-muted">{feedbackSource(item.sourceEvent)}</p>
        </>
      ),
    },
  ]

  return (
    <div ref={listRef} className="space-y-4">
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        Testimonials
      </h2>
      <BulkBar
        total={ids.length}
        what="waiting"
        count={selection.selected.length}
        onToggleAll={() => selection.set(selection.selected.length === ids.length ? [] : ids)}
      >
        <AdminButton
          size="sm"
          icon={XCircle}
          busy={bulk.busy}
          disabled={busyId !== null || isLoading}
          onClick={() => void rejectSelected()}
        >
          Reject {selection.selected.length} selected
        </AdminButton>
      </BulkBar>
      <AdminDataTable
        columns={columns}
        data={testimonials}
        keyExtractor={(item) => item.id}
        label="Testimonials"
        loading={isLoading}
        rowActions={(item) => (
          <div data-row={item.id} className="flex flex-wrap items-center gap-1.5 md:flex-nowrap md:justify-end">
            {decisionsFor(item).map((action, index) => (
              <AdminButton
                key={action}
                size="sm"
                variant={index === 0 ? 'secondary' : 'ghost'}
                disabled={busyId === item.id || isLoading}
                onClick={() => decide(item, action)}
              >
                {DECISION_LABEL[action]}
              </AdminButton>
            ))}
            <AdminButton
              size="sm"
              variant="ghost"
              icon={Pencil}
              disabled={busyId === item.id || isLoading}
              onClick={() => setEditing(item)}
              aria-label={`Edit testimonial from ${item.authorName}`}
            />
          </div>
        )}
        emptyTitle={status === 'pending' ? 'Nothing is waiting for review' : 'No testimonials here'}
        emptyDescription={
          status === 'pending' ? 'New testimonials appear here first.' : 'Choose another status to see more.'
        }
      />
      <TestimonialEditDialog
        testimonial={editing}
        onClose={() => setEditing(null)}
        onSave={saveText}
      />
    </div>
  )
}
