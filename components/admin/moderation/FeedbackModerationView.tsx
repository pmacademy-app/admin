'use client'

import React, { useState } from 'react'
import { Pencil } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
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
import { useRowAction } from '@/components/admin/moderation/use-row-action'
import { apiPatch } from '@/lib/api/client'
import type { TestimonialAction, TestimonialItem } from '@/lib/admin/feedback-service'
import { formatDate } from '@/lib/admin/format'

interface FeedbackModerationViewProps {
  testimonials: TestimonialItem[]
  status: string
  isLoading: boolean
  refresh: () => void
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

export function FeedbackModerationView({ testimonials, status, isLoading, refresh }: FeedbackModerationViewProps) {
  const { busyId, run } = useRowAction(refresh)
  const [editing, setEditing] = useState<TestimonialItem | null>(null)

  /** The server refuses when the testimonial is no longer what is on screen. */
  const change = (item: TestimonialItem, body: { action: TestimonialAction; updatedContent?: string }) =>
    apiPatch<ChangeAnswer>(`/api/admin/feedback/${item.id}`, {
      ...body,
      expectedStatus: item.status,
      expectedIsPublished: item.isPublished,
    })

  const decide = (item: TestimonialItem, action: Decision) =>
    run(item.id, change(item, { action }), (answer) => doneText(action, item, answer))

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
        <PersonCell
          userId={item.userId}
          name={item.authorLookupFailed ? NAME_UNKNOWN : item.authorName}
          detail={item.authorRole}
        />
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
    <>
      <AdminDataTable
        columns={columns}
        data={testimonials}
        keyExtractor={(item) => item.id}
        label="Testimonials"
        loading={isLoading}
        rowActions={(item) => (
          <div className="flex flex-wrap items-center gap-1.5 md:flex-nowrap md:justify-end">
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
    </>
  )
}
