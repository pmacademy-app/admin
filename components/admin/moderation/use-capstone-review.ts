'use client'

import { useState } from 'react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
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
import type { ModerationCapstoneRow } from '@/lib/admin/moderation-service'

export const FEEDBACK_ID = 'capstone-feedback'

interface CapstoneReviewOptions {
  capstone: ModerationCapstoneRow | null
  drafts: ReviewDrafts
  /** The decision is saved: show the next capstone, or this one as it is now. */
  onDecided: () => void
  /** What is on screen is out of date. */
  refresh: () => void
}

/** The scores and feedback for the open capstone, and saving the decision. */
export function useCapstoneReview({ capstone, drafts, onDecided, refresh }: CapstoneReviewOptions) {
  const { toast } = useAdminToast()
  const [saving, setSaving] = useState<CapstoneDecision | null>(null)
  // About the review just saved. It stays while the next capstone is on screen.
  const [lastSaved, setLastSaved] = useState<ReviewNotice | null>(null)
  const { draft, change, discard } = drafts

  const requirements = (capstone && getCapstoneDefinition(capstone.moduleSlug)?.requirements) || []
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
    return missing === null
  }

  const save = async (decision: CapstoneDecision) => {
    if (!capstone) return
    setSaving(decision)
    setLastSaved(null)
    const result = await apiPost<SavedDecision>(`/api/admin/capstones/${capstone.id}/review`, {
      action: decision,
      scores: draft.scores,
      feedback: draft.feedback.trim() || undefined,
      // The server refuses if the learner has sent a newer version than the one on screen.
      expectedSubmittedAt: capstone.submittedAt,
      // And if another admin has decided on it in the meantime.
      expectedStatus: capstone.status,
      expectedIsPublic: capstone.isPublic,
    })
    setSaving(null)

    if (result.ok) {
      const name = capstone.learnerName
      const reach = capstoneReach(capstone)
      const problem = decisionProblem(decision, reach, result.data)
      toast(decisionDone(decision, name, reach, result.data), 'success')
      setLastSaved(
        problem && {
          variant: problem.urgent ? 'warning' : 'info',
          title: `Decision saved for ${name}`,
          description: problem.text,
        }
      )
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
    notice: draft.notice,
    lastSaved,
    saving,
    scoresMissing: draft.tried !== null && firstUnscored !== undefined,
    feedbackMissing: draft.tried !== null && draft.tried !== 'approve' && !draft.feedback.trim(),
    setScore: (id: string, score: number) => change({ scores: { ...draft.scores, [id]: score } }),
    setFeedback: (feedback: string) => change({ feedback }),
    check,
    save,
  }
}
