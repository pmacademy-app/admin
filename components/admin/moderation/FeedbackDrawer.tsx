'use client'

import React, { useEffect, useRef } from 'react'
import Link from 'next/link'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { FeedbackLesson, noCommentText } from '@/components/admin/moderation/FeedbackLesson'
import { feedbackSender, type AdminFeedbackItem } from '@/components/admin/moderation/FeedbackListView'
import { FEEDBACK_STATUS, feedbackSource, statusText } from '@/components/admin/moderation/moderation-status'
import { Fact, FactList } from '@/components/admin/users/detail-rows'
import { formatDateTime, humanizeKey } from '@/lib/admin/format'

interface FeedbackDrawerProps {
  /** The drawer is open while there is one. */
  item: AdminFeedbackItem | null
  isSaving: boolean
  onSetStatus: (item: AdminFeedbackItem, status: string) => void
  onClose: () => void
}

export function FeedbackDrawer({ item, isSaving, onSetStatus, onClose }: FeedbackDrawerProps) {
  // After a failed lookup the account can still be there.
  const mayHaveAccount = item && item.userId && (item.userExists || item.authorLookupFailed)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const shownId = useRef<string | null>(null)
  // When the next one takes the place of the last, the focus goes to it. Opening is the drawer's job.
  useEffect(() => {
    const id = item?.id ?? null
    if (id && shownId.current && id !== shownId.current) headingRef.current?.focus()
    shownId.current = id
  }, [item?.id])

  return (
    <AdminDrawer
      open={item !== null}
      onOpenChange={(open) => !open && onClose()}
      title={item && !item.authorLookupFailed ? `Feedback from ${item.authorName}` : 'Feedback'}
      description={item && (item.authorLookupFailed ? 'Name and email could not be loaded' : feedbackSender(item))}
    >
      {item && (
        <>
          <div className="space-y-2">
            <h3 ref={headingRef} tabIndex={-1} className="text-xs font-semibold text-admin-fg">
              {item.authorLookupFailed ? 'What they wrote' : `What ${item.authorName} wrote`}
            </h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-admin-fg [overflow-wrap:anywhere]">
              {item.content || noCommentText(item.rating)}
            </p>
            <div className="text-xs">
              <FeedbackLesson item={item} />
            </div>
          </div>

          <section aria-labelledby="feedback-status" className="space-y-2.5 border-t border-admin-border pt-4">
            <div className="flex items-center justify-between gap-3">
              <h3 id="feedback-status" className="text-xs font-semibold text-admin-fg">
                Status
              </h3>
              <AdminStatusBadge status={item.status} {...statusText(FEEDBACK_STATUS, item.status)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(FEEDBACK_STATUS)
                .filter(([status]) => status !== item.status)
                .map(([status, { label }]) => (
                  <AdminButton key={status} size="sm" disabled={isSaving} onClick={() => onSetStatus(item, status)}>
                    {label}
                  </AdminButton>
                ))}
            </div>
          </section>

          <section aria-label="Details" className="border-t border-admin-border pt-4">
            <FactList>
              <Fact label="About">{humanizeKey(item.category)}</Fact>
              <Fact label="Rating">{item.rating === null ? 'None' : `${item.rating} of 5`}</Fact>
              <Fact label="Asked">{feedbackSource(item.sourceEvent)}</Fact>
              <Fact label="Sent">{formatDateTime(item.createdAt)}</Fact>
            </FactList>
          </section>

          {(item.authorEmail || mayHaveAccount) && (
            <div className="flex flex-wrap gap-2 border-t border-admin-border pt-4">
              {item.userId && mayHaveAccount && (
                <Link
                  href={`/admin/users?userId=${encodeURIComponent(item.userId)}`}
                  className={adminButtonClass({ size: 'sm' })}
                >
                  Open their account
                </Link>
              )}
              {item.authorEmail && (
                <a href={`mailto:${item.authorEmail}`} className={adminButtonClass({ size: 'sm' })}>
                  Write an email
                </a>
              )}
            </div>
          )}
        </>
      )}
    </AdminDrawer>
  )
}
