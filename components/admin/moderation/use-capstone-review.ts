'use client'

import { useState } from 'react'
import {
  capstoneReach,
  decisionDone,
  decisionProblem,
  type CapstoneDecision,
  type SavedDecision,
} from '@/components/admin/moderation/capstone-visibility'
import { firstScoreId } from '@/components/admin/moderation/CapstoneRubric'
import { capstoneConflictText, type CapstoneNow } from '@/components/admin/moderation/moderation-status'
import type { ReviewDrafts, ReviewNotice } from '@/components/admin/moderation/use-review-drafts'
import { getCapstoneDefinition } from '@/config/capstones'
import { apiPost } from '@/lib/api/client'
import { CAPSTONE_PASS_SCORE, requirementsBelowPass } from '@/lib/capstones/rubric'
import type { ModerationCapstoneRow } from '@/lib/admin/moderation-service'

export const FEEDBACK_ID = 'capstone-feedback'

interface CapstoneReviewOptions {
  isOpen: boolean
  capstone: ModerationCapstoneRow | null
  drafts: ReviewDrafts
  /** The decision is saved: show the next capstone, or this one as it is now. */
  onDecided: () => void
  /** What is on screen is out of date. */
  refresh: () => void
}

/** The scores and feedback for the open capstone, and saving the decision. */
export function useCapstoneReview({ isOpen, capstone, drafts, onDecided, refresh }: CapstoneReviewOptions) {
  const [saving, setSaving] = useState<CapstoneDecision | null>(null)
  // About the review just saved. It stays while the next capstone is on screen. A toast would
  // cover the buttons that decide on that one.
  const [lastSaved, setLastSaved] = useState<ReviewNotice | null>(null)
  if (!isOpen && lastSaved) setLastSaved(null)
  const { draft, change, discard } = drafts

  const requirements = (capstone && getCapstoneDefinition(capstone.moduleSlug, capstone.briefVersion)?.requirements) || []
  const firstUnscored = requirements.find(({ id }) => draft.scores[id] === undefined)

  /** Whether the decision can be sent. If not, says what is missing and moves the focus there. */
  const check = (decision: CapstoneDecision): boolean => {
    const missing = firstUnscored
      ? firstScoreId(firstUnscored.id)
      : decision !== 'approve' && !draft.feedback.trim()
        ? FEEDBACK_ID
        : null
    change({ tried: missing ? decision : null, notice: null })
    if (missing) document.getElementById(missing)?.focus()
    if (missing || !capstone) return false

    const below =
      decision === 'approve' ? requirementsBelowPass(capstone.moduleSlug, draft.scores, capstone.briefVersion) : []
    if (below.length === 0) return true
    change({
      notice: {
        variant: 'warning',
        title: `To approve, score at least ${CAPSTONE_PASS_SCORE} on every part`,
        description: `Below that now: ${below.join(', ')}. Ask for changes instead, or correct the score.`,
      },
    })
    return false
  }

  const save = async (decision: CapstoneDecision) => {
    if (!capstone) return
    setSaving(decision)
    setLastSaved(null)
    const result = await apiPost<SavedDecision>(`/api/admin/capstones/${capstone.id}/review`, {
      action: decision,
      scores: draft.scores,
      feedback: draft.feedback.trim() || undefined,
      emailLearner: draft.emailLearner,
      // The server refuses if the learner has sent a newer version than the one on screen.
      expectedSubmittedAt: capstone.submittedAt,
      // And if another admin has decided on it in the meantime.
      expectedStatus: capstone.status,
      expectedIsPublic: capstone.isPublic,
    })
    setSaving(null)

    if (result.ok) {
      const reach = capstoneReach(capstone)
      const problem = decisionProblem(decision, reach, result.data)
      setLastSaved({
        variant: !problem ? 'success' : problem.urgent ? 'warning' : 'info',
        title: decisionDone(decision, capstone.learnerName, reach, result.data),
        description: problem?.text,
      })
      // Their next version starts with a blank review.
      discard([draft])
      onDecided()
      return
    }
    const { status, message, extra } = result.error
    change(
      status === 409
        ? {
            wasRefused: true,
            notice: { variant: 'warning', ...capstoneConflictText(extra?.current as CapstoneNow | undefined) },
          }
        : { notice: { variant: 'danger', title: 'The review was not saved', description: message } }
    )
    if (status === 409 || status === 404) refresh()
  }

  return {
    requirements,
    scores: draft.scores,
    feedback: draft.feedback,
    emailLearner: draft.emailLearner,
    notice: draft.notice,
    lastSaved,
    saving,
    scoresMissing: draft.tried !== null && firstUnscored !== undefined,
    feedbackMissing: draft.tried !== null && draft.tried !== 'approve' && !draft.feedback.trim(),
    setScore: (id: string, score: number) => change({ scores: { ...draft.scores, [id]: score } }),
    setFeedback: (feedback: string) => change({ feedback }),
    setEmailLearner: (emailLearner: boolean) => change({ emailLearner }),
    check,
    save,
  }
}
