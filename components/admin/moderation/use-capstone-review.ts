'use client'

import { useState } from 'react'
import type { AdminAlertVariant } from '@/components/admin/ui/AdminAlert'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { firstScoreId, type RubricScores } from '@/components/admin/moderation/CapstoneRubric'
import { capstoneConflictText, type CapstoneNow } from '@/components/admin/moderation/moderation-status'
import { getCapstoneDefinition } from '@/config/capstones'
import { apiPost } from '@/lib/api/client'
import type { AdminCapstoneRow } from '@/lib/admin/achievements-aggregation'

export type CapstoneDecision = 'approve' | 'request_changes' | 'reject'

interface ReviewNotice {
  variant: AdminAlertVariant
  title: string
  description?: string
}

interface ReviewDraft {
  capstoneId: string | null
  scores: RubricScores
  feedback: string
  /** The decision that was tried while something was missing. */
  tried: CapstoneDecision | null
  notice: ReviewNotice | null
}

const newDraft = (capstoneId: string | null): ReviewDraft => ({
  capstoneId,
  scores: {},
  feedback: '',
  tried: null,
  notice: null,
})

export const FEEDBACK_ID = 'capstone-feedback'

const DONE: Record<CapstoneDecision, (name: string) => string> = {
  approve: (name) => `Approved ${name}’s capstone`,
  request_changes: (name) => `Asked ${name} for changes`,
  reject: (name) => `Rejected ${name}’s capstone. It stays private.`,
}

/** The decision is saved, but something that goes with it is not. */
function savedNotice(
  name: string,
  saved: { feedbackStored: boolean; learnerCachePurged: boolean }
): ReviewNotice | null {
  if (saved.feedbackStored === false) {
    return {
      variant: 'info',
      title: `Decision saved for ${name}`,
      description: 'The scores and feedback could not be stored, so the learner won’t see them on the capstone.',
    }
  }
  if (saved.learnerCachePurged === false) {
    return {
      variant: 'info',
      title: `Decision saved for ${name}`,
      description: 'Their public page can show the old state for a few minutes.',
    }
  }
  return null
}

interface CapstoneReviewOptions {
  capstoneId: string | null
  capstone: AdminCapstoneRow | null
  /** The decision is saved: show the next capstone, or this one as it is now. */
  onDecided: () => void
  /** What is on screen is out of date. */
  refresh: () => void
}

/** The scores and feedback for the open capstone, and saving the decision. */
export function useCapstoneReview({ capstoneId, capstone, onDecided, refresh }: CapstoneReviewOptions) {
  const { toast } = useAdminToast()
  const [saving, setSaving] = useState<CapstoneDecision | null>(null)
  // About the review just saved. It stays while the next capstone is on screen.
  const [lastSaved, setLastSaved] = useState<ReviewNotice | null>(null)
  const [stored, setDraft] = useState(() => newDraft(capstoneId))
  // Another capstone starts blank. Closing and opening the same one keeps what was written.
  const isOther = capstoneId !== null && stored.capstoneId !== capstoneId
  if (isOther) setDraft(newDraft(capstoneId))
  const draft = isOther ? newDraft(capstoneId) : stored

  const requirements = (capstone && getCapstoneDefinition(capstone.moduleSlug)?.requirements) || []
  const firstUnscored = requirements.find(({ id }) => draft.scores[id] === undefined)
  const change = (part: Partial<ReviewDraft>) => setDraft((current) => ({ ...current, ...part }))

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
    const result = await apiPost<{ feedbackStored: boolean; learnerCachePurged: boolean }>(
      `/api/admin/capstones/${capstone.id}/review`,
      {
        action: decision,
        scores: draft.scores,
        feedback: draft.feedback.trim() || undefined,
        // The server refuses if the learner has sent a newer version than the one on screen.
        expectedSubmittedAt: capstone.submittedAt,
        // And if another admin has decided on it in the meantime.
        expectedStatus: capstone.status,
        expectedIsPublic: capstone.isPublic,
      }
    )
    setSaving(null)

    if (result.ok) {
      toast(DONE[decision](capstone.learnerName), 'success')
      setLastSaved(savedNotice(capstone.learnerName, result.data))
      onDecided()
      return
    }
    const { status, message, extra } = result.error
    change({
      notice:
        status === 409
          ? { variant: 'warning', ...capstoneConflictText(extra?.current as CapstoneNow | undefined) }
          : { variant: 'danger', title: 'The review was not saved', description: message },
    })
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
