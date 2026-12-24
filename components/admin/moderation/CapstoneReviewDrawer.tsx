'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, FileCheck2, Globe, Lock } from 'lucide-react'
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
import {
  capstoneReach,
  decisionEffect,
  decisionQuestion,
  DECISION_LABEL,
  reachText,
  type CapstoneDecision,
} from '@/components/admin/moderation/capstone-visibility'
import { CapstoneRubric } from '@/components/admin/moderation/CapstoneRubric'
import { CapstoneText } from '@/components/admin/moderation/CapstoneText'
import type { OpenCapstone } from '@/components/admin/moderation/ModerationWorkspace'
import { capstoneStatus, capstoneWait, NAME_UNKNOWN } from '@/components/admin/moderation/moderation-status'
import { FEEDBACK_ID, useCapstoneReview } from '@/components/admin/moderation/use-capstone-review'
import type { ReviewDrafts, ReviewNotice } from '@/components/admin/moderation/use-review-drafts'
import { getCapstoneDefinition } from '@/config/capstones'
import { formatDate, formatNumber } from '@/lib/admin/format'
import type { ModerationCapstoneRow } from '@/lib/admin/moderation-service'
import { learnerUrl } from '@/lib/learner-url'

/** The longest feedback the server accepts. */
const MAX_FEEDBACK = 4000

const DECISIONS: CapstoneDecision[] = ['approve', 'request_changes', 'reject']
const effectId = (decision: CapstoneDecision) => `capstone-effect-${decision}`

interface CapstoneReviewDrawerProps {
  /** The drawer is open while there is one. */
  capstoneId: string | null
  /** What the server has read, which may still be the capstone before this one. */
  opened: OpenCapstone
  drafts: ReviewDrafts
  /** Another capstone that waits. It opens by itself once this one is decided. */
  next: { learnerName: string; open: () => void } | null
  onClose: () => void
  onDecided: () => void
  refresh: () => void
}

export function CapstoneReviewDrawer({
  capstoneId,
  opened,
  drafts,
  next,
  onClose,
  onDecided,
  refresh,
}: CapstoneReviewDrawerProps) {
  const isLoaded = opened.id === capstoneId
  const capstone = isLoaded ? opened.capstone : null
  const review = useCapstoneReview({ isOpen: capstoneId !== null, capstone, drafts, onDecided, refresh })
  const [confirming, setConfirming] = useState<CapstoneDecision | null>(null)
  const canDecide = capstone?.status === 'submitted'
  const reach = capstone && capstoneReach(capstone)
  const question = confirming && reach && decisionQuestion(confirming, reach)

  const decide = (decision: CapstoneDecision) => {
    if (!reach || !review.check(decision)) return
    if (decisionQuestion(decision, reach)) setConfirming(decision)
    else void review.save(decision)
  }

  return (
    <>
      <AdminDrawer
        open={capstoneId !== null}
        onOpenChange={(open) => !open && onClose()}
        title={capstone?.capstoneTitle ?? 'Capstone'}
        description={
          capstone &&
          `${capstone.learnerLookupFailed ? NAME_UNKNOWN : capstone.learnerName}, ${capstone.moduleTitle}`
        }
        size="lg"
        className="lg:max-w-5xl"
        busy={review.saving !== null}
        footer={
          canDecide ? (
            <>
              <AdminButton
                variant="ghost"
                disabled={review.saving !== null}
                aria-describedby={effectId('reject')}
                onClick={() => decide('reject')}
              >
                {DECISION_LABEL.reject}
              </AdminButton>
              <AdminButton
                disabled={review.saving !== null}
                aria-describedby={effectId('request_changes')}
                onClick={() => decide('request_changes')}
              >
                {DECISION_LABEL.request_changes}
              </AdminButton>
              <AdminButton
                variant="primary"
                busy={review.saving === 'approve'}
                disabled={review.saving !== null}
                aria-describedby={effectId('approve')}
                onClick={() => decide('approve')}
              >
                {DECISION_LABEL.approve}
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
        <div className="flex flex-col gap-4 lg:h-full">
          {review.lastSaved && <ReviewMessage {...review.lastSaved} />}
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
            <div className="grid gap-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-0">
              <LearnerWork key={capstone.id} capstone={capstone} />
              <div className="relative min-w-0 space-y-6 max-lg:border-t max-lg:border-admin-border max-lg:pt-5 lg:overflow-y-auto lg:pl-6 lg:pr-1">
                {review.notice && <ReviewMessage {...review.notice} />}
                {canDecide && reach ? (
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
                        readOnly={review.saving !== null}
                      />
                    </AdminField>
                    <label className="flex cursor-pointer items-start gap-2.5 text-sm text-admin-fg">
                      <input
                        type="checkbox"
                        checked={review.emailLearner}
                        onChange={(event) => review.setEmailLearner(event.target.checked)}
                        disabled={review.saving !== null}
                        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-admin-accent"
                      />
                      <span>
                        Email the learner
                        <span className="block text-xs leading-relaxed text-admin-fg-muted">
                          They always get a note in the app.
                        </span>
                      </span>
                    </label>
                    <section aria-labelledby="capstone-effects" className="space-y-2">
                      <h3 id="capstone-effects" className="text-sm font-semibold text-admin-fg">
                        What each decision does
                      </h3>
                      <ul className="space-y-1.5 text-xs leading-relaxed text-admin-fg-muted">
                        {DECISIONS.map((decision) => (
                          <li key={decision} id={effectId(decision)}>
                            <strong className="font-semibold text-admin-fg">{DECISION_LABEL[decision]}</strong>{' '}
                            {decisionEffect(decision, reach)}
                          </li>
                        ))}
                      </ul>
                    </section>
                  </>
                ) : (
                  <>
                    <Outcome capstone={capstone} />
                    {review.feedback.trim() && <UnsentFeedback feedback={review.feedback} />}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </AdminDrawer>

      <AdminConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={question?.title ?? ''}
        description={question?.description}
        confirmLabel={confirming ? DECISION_LABEL[confirming] : undefined}
        tone={confirming === 'reject' ? 'danger' : 'default'}
        onConfirm={() => confirming && review.save(confirming)}
      />
    </>
  )
}

/** What became of the decision. The buttons stay in view while the rest scrolls, so this comes to them. */
function ReviewMessage({ variant, title, description }: ReviewNotice) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [title])
  return (
    <div ref={ref}>
      <AdminAlert announce variant={variant} title={title} description={description} />
    </div>
  )
}

function LearnerWork({ capstone }: { capstone: ModerationCapstoneRow }) {
  const ref = useRef<HTMLElement>(null)
  const reach = capstoneReach(capstone)
  const brief = getCapstoneDefinition(capstone.moduleSlug, capstone.briefVersion)
  const ReachIcon = reach.isLive === false ? Lock : Globe
  // The buttons of the capstone before this one are gone, so the focus is on the dialog or the page,
  // or still in the question about that one, which takes a moment to fade out.
  useEffect(() => {
    const focused = document.activeElement
    if (focused?.contains(ref.current) || focused?.closest('[role="alertdialog"]')) {
      ref.current?.focus({ preventScroll: true })
    }
  }, [])

  return (
    <article
      ref={ref}
      // It scrolls on its own, so the keyboard has to reach it.
      tabIndex={0}
      aria-label={`What ${capstone.learnerName} sent`}
      className="focus-inset relative min-w-0 space-y-4 rounded-md lg:overflow-y-auto lg:border-r lg:border-admin-border lg:pr-6"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs tabular-nums text-admin-fg-muted">
        <AdminStatusBadge status={capstone.status} {...capstoneStatus(capstone)} />
        {capstone.status !== 'draft' && <span>Sent {formatDate(capstone.submittedAt)}</span>}
        <span>{capstoneWait(capstone)}</span>
        <span>{formatNumber(capstone.wordCount)} words</span>
        {capstone.userId && (
          <Link
            href={`/admin/users?userId=${encodeURIComponent(capstone.userId)}`}
            // In a new tab, so a review that is not sent stays where it is.
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-admin-accent underline-offset-2 hover:underline"
          >
            Open their account
            <ExternalLink aria-hidden="true" className="size-3" />
            <span className="sr-only">, opens in a new tab</span>
          </Link>
        )}
      </div>
      {capstone.status === 'submitted' && (
        <p className="flex items-start gap-2 text-sm font-medium text-admin-fg">
          <ReachIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-admin-fg-muted" />
          {reachText(reach)}
        </p>
      )}
      {brief && (
        <details className="rounded-md border border-admin-border p-3">
          <summary className="cursor-pointer rounded text-sm font-medium text-admin-fg">
            The brief they worked from
          </summary>
          <div className="mt-3">
            <CapstoneText text={[brief.scenario, brief.dataPack].filter(Boolean).join('\n\n')} />
          </div>
        </details>
      )}
      {capstone.content.trim() ? (
        <CapstoneText text={capstone.content} />
      ) : (
        <p className="text-sm text-admin-fg-muted">The learner sent no text.</p>
      )}
    </article>
  )
}

/** What was decided, and who can see the capstone now. */
function Outcome({ capstone }: { capstone: ModerationCapstoneRow }) {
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
            : capstone.learnerLookupFailed
              ? 'It is approved. Whether their portfolio shows it could not be checked.'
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

/** Someone else decided first. What was written can still be copied. */
function UnsentFeedback({ feedback }: { feedback: string }) {
  return (
    <section aria-labelledby="capstone-unsent" className="space-y-2">
      <h3 id="capstone-unsent" className="text-sm font-semibold text-admin-fg">
        Your feedback, not sent
      </h3>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-admin-fg-muted [overflow-wrap:anywhere]">
        {feedback}
      </p>
    </section>
  )
}
