'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, FileCheck2 } from 'lucide-react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { CapstoneRubric } from '@/components/admin/moderation/CapstoneRubric'
import type { OpenCapstone } from '@/components/admin/moderation/ModerationWorkspace'
import { capstoneStatus, capstoneWait } from '@/components/admin/moderation/moderation-status'
import {
  FEEDBACK_ID,
  useCapstoneReview,
  type CapstoneDecision,
} from '@/components/admin/moderation/use-capstone-review'
import type { AdminCapstoneRow } from '@/lib/admin/achievements-aggregation'
import { formatDate, formatNumber } from '@/lib/admin/format'
import { learnerUrl } from '@/lib/learner-url'

/** The longest feedback the server accepts. */
const MAX_FEEDBACK = 4000

interface CapstoneReviewDrawerProps {
  /** The drawer is open while there is one. */
  capstoneId: string | null
  /** What the server has read, which may still be the capstone before this one. */
  opened: OpenCapstone
  /** Another capstone that waits. It opens by itself once this one is decided. */
  next: { learnerName: string; open: () => void } | null
  onClose: () => void
  onDecided: () => void
  refresh: () => void
}

export function CapstoneReviewDrawer({
  capstoneId,
  opened,
  next,
  onClose,
  onDecided,
  refresh,
}: CapstoneReviewDrawerProps) {
  const isLoaded = opened.id === capstoneId
  const capstone = isLoaded ? opened.capstone : null
  const review = useCapstoneReview({ capstoneId, capstone, onDecided, refresh })
  const [confirming, setConfirming] = useState<Exclude<CapstoneDecision, 'approve'> | null>(null)
  const canDecide = capstone?.status === 'submitted'

  const decide = (decision: CapstoneDecision) => {
    if (!review.check(decision)) return
    if (decision === 'approve') void review.save(decision)
    else setConfirming(decision)
  }

  return (
    <>
      <AdminDrawer
        open={capstoneId !== null}
        onOpenChange={(open) => !open && onClose()}
        title={capstone?.capstoneTitle ?? 'Capstone'}
        description={capstone && `${capstone.learnerName}, ${capstone.moduleTitle}`}
        size="lg"
        className="lg:max-w-5xl"
        busy={review.saving !== null}
        footer={
          canDecide ? (
            <>
              <AdminButton variant="ghost" disabled={review.saving !== null} onClick={() => decide('reject')}>
                Reject
              </AdminButton>
              <AdminButton disabled={review.saving !== null} onClick={() => decide('request_changes')}>
                Ask for changes
              </AdminButton>
              <AdminButton variant="primary" busy={review.saving === 'approve'} onClick={() => decide('approve')}>
                Approve and publish
              </AdminButton>
            </>
          ) : capstone && next ? (
            <>
              <AdminButton onClick={onClose}>Close</AdminButton>
              <AdminButton variant="primary" onClick={next.open}>
                Next: {next.learnerName}
              </AdminButton>
            </>
          ) : undefined
        }
      >
        {!isLoaded ? (
          <div role="status" aria-label="Loading the capstone" className="space-y-3">
            <AdminSkeleton className="h-5 w-48" />
            <AdminSkeleton className="h-64 w-full" />
          </div>
        ) : opened.failed ? (
          <AdminErrorState title="This capstone could not be loaded" onRetry={refresh} />
        ) : !capstone ? (
          <AdminEmptyState
            icon={FileCheck2}
            title="This capstone no longer exists"
            description="The learner may have deleted their account."
          />
        ) : (
          <div className="grid gap-6 lg:h-full lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-0">
            <LearnerWork key={capstone.id} capstone={capstone} />
            <div className="min-w-0 space-y-6 max-lg:border-t max-lg:border-admin-border max-lg:pt-5 lg:overflow-y-auto lg:pl-6 lg:pr-1">
              {review.lastSaved && <AdminAlert announce {...review.lastSaved} />}
              {review.notice && <AdminAlert announce {...review.notice} />}
              {canDecide ? (
                <>
                  {review.requirements.length > 0 && (
                    <CapstoneRubric
                      requirements={review.requirements}
                      scores={review.scores}
                      onScore={review.setScore}
                      showMissing={review.scoresMissing}
                      disabled={review.saving !== null}
                    />
                  )}
                  <AdminField
                    id={FEEDBACK_ID}
                    label="Feedback"
                    hint="The learner reads this. Needed when you ask for changes or reject."
                    error={review.feedbackMissing ? 'Say what to change, or why it is rejected.' : undefined}
                  >
                    <AdminTextarea
                      rows={6}
                      maxLength={MAX_FEEDBACK}
                      value={review.feedback}
                      onChange={(event) => review.setFeedback(event.target.value)}
                    />
                  </AdminField>
                </>
              ) : (
                <Outcome capstone={capstone} />
              )}
            </div>
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={confirming === 'reject' ? 'Reject this capstone?' : 'Ask for changes?'}
        description={
          confirming === 'reject'
            ? 'It stays private. The learner gets your feedback.'
            : 'It stays private until they send a new version. The learner gets your feedback.'
        }
        confirmLabel={confirming === 'reject' ? 'Reject' : 'Ask for changes'}
        tone={confirming === 'reject' ? 'danger' : 'default'}
        onConfirm={() => confirming && review.save(confirming)}
      />
    </>
  )
}

function LearnerWork({ capstone }: { capstone: AdminCapstoneRow }) {
  const ref = useRef<HTMLElement>(null)
  // The buttons of the capstone before this one are gone, and the focus with them.
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus()
  }, [])

  return (
    <article
      ref={ref}
      // It scrolls on its own, so the keyboard has to reach it.
      tabIndex={0}
      aria-label={`What ${capstone.learnerName} sent`}
      className="focus-inset min-w-0 space-y-4 rounded-md lg:overflow-y-auto lg:border-r lg:border-admin-border lg:pr-6"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs tabular-nums text-admin-fg-muted">
        <AdminStatusBadge status={capstone.status} {...capstoneStatus(capstone)} />
        {capstone.status !== 'draft' && <span>Sent {formatDate(capstone.submittedAt)}</span>}
        <span>{capstoneWait(capstone)}</span>
        <span>{formatNumber(capstone.wordCount)} words</span>
        {capstone.userId && (
          <Link
            href={`/admin/users?userId=${encodeURIComponent(capstone.userId)}`}
            className="font-semibold text-admin-accent underline-offset-2 hover:underline"
          >
            Open their account
          </Link>
        )}
      </div>
      {capstone.content.trim() ? (
        <p className="max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-admin-fg [overflow-wrap:anywhere]">
          {capstone.content}
        </p>
      ) : (
        <p className="text-sm text-admin-fg-muted">The learner sent no text.</p>
      )}
    </article>
  )
}

/** What was decided, and who can see the capstone now. */
function Outcome({ capstone }: { capstone: AdminCapstoneRow }) {
  if (capstone.status === 'draft') {
    return <p className="text-sm text-admin-fg-muted">The learner is still writing. You can review it once they send it.</p>
  }
  return (
    <section aria-labelledby="capstone-outcome" className="space-y-3">
      <h3 id="capstone-outcome" className="text-sm font-semibold text-admin-fg">
        {capstone.reviewedAt ? `Reviewed on ${formatDate(capstone.reviewedAt)}` : 'Reviewed'}
      </h3>
      <p className="text-sm leading-relaxed text-admin-fg-muted">
        {!capstone.isPublic
          ? 'It is private. Only the learner can see it.'
          : capstone.publicPath
            ? 'It is published on their portfolio.'
            : 'It is approved, but their portfolio is private, so nobody else can open it yet.'}
      </p>
      {capstone.publicPath && (
        <a
          href={learnerUrl(capstone.publicPath)}
          target="_blank"
          rel="noopener noreferrer"
          className={adminButtonClass({ size: 'sm' })}
        >
          <ExternalLink aria-hidden="true" className="size-3.5" />
          Open the public page
        </a>
      )}
    </section>
  )
}
