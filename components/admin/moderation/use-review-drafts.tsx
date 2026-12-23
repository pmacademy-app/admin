'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import type { AdminAlertVariant } from '@/components/admin/ui/AdminAlert'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { useLeaveGuard } from '@/components/admin/ui/use-leave-guard'
import type { CapstoneDecision } from '@/components/admin/moderation/capstone-visibility'
import type { RubricScores } from '@/components/admin/moderation/CapstoneRubric'
import { newerVersionText } from '@/components/admin/moderation/moderation-status'
import type { ModerationCapstoneRow } from '@/lib/admin/moderation-service'

export interface ReviewNotice {
  variant: AdminAlertVariant
  title: string
  description?: string
}

/** A review that is not sent yet. It belongs to one version of one capstone. */
export interface ReviewDraft {
  capstoneId: string
  learnerName: string
  /** When the version it is about was sent. Null until that version is on screen. */
  submittedAt: string | null
  /** The server refused it, so it goes along to the version that is shown next. */
  wasRefused: boolean
  scores: RubricScores
  feedback: string
  /** Send the learner an email about it. On for each new review. */
  emailLearner: boolean
  /** The decision that was tried while something was missing. */
  tried: CapstoneDecision | null
  notice: ReviewNotice | null
}

const hasText = (draft: ReviewDraft) => draft.feedback.trim() !== ''

/** The review for what is on screen: what was written for this version, or a blank one. */
function draftFor(id: string, capstone: ModerationCapstoneRow | null, stored: ReviewDraft | undefined): ReviewDraft {
  const version = { learnerName: capstone?.learnerName ?? 'this learner', submittedAt: capstone?.submittedAt ?? null }
  const isOlder = stored?.submittedAt && version.submittedAt && stored.submittedAt !== version.submittedAt
  if (stored && !isOlder) return capstone ? { ...stored, ...version } : stored
  // Scores alone are about the older version. Text is kept, with a warning.
  if (stored && capstone && (stored.wasRefused || hasText(stored))) {
    const notice: ReviewNotice | null =
      capstone.status === 'submitted' ? { variant: 'warning', ...newerVersionText(capstone.submittedAt) } : stored.notice
    return { ...stored, ...version, wasRefused: false, notice }
  }
  return { capstoneId: id, ...version, wasRefused: false, scores: {}, feedback: '', emailLearner: true, tried: null, notice: null }
}

/**
 * The reviews that are not sent yet, one for each capstone. The whole moderation page keeps them,
 * so they survive a closed drawer and a list that is read again. `askBefore` runs an action that
 * throws away written feedback only after a yes; render `question` once.
 */
export function useReviewDrafts(capstoneId: string | null, capstone: ModerationCapstoneRow | null) {
  const router = useRouter()
  const [drafts, setDrafts] = React.useState<Record<string, ReviewDraft>>({})
  const unsent = Object.values(drafts).filter(hasText)
  const { leavingTo, stay } = useLeaveGuard(unsent.length > 0)
  const [asking, setAsking] = React.useState<{ lost: ReviewDraft[]; action: () => void } | null>(null)

  const discard = (lost: ReviewDraft[]) =>
    setDrafts((all) =>
      Object.fromEntries(Object.entries(all).filter(([id]) => !lost.some((draft) => draft.capstoneId === id)))
    )
  const lost = asking?.lost ?? unsent

  return {
    draft: draftFor(capstoneId ?? '', capstone, capstoneId ? drafts[capstoneId] : undefined),
    change: (part: Partial<ReviewDraft>) => {
      if (!capstoneId) return
      setDrafts((all) => ({ ...all, [capstoneId]: { ...draftFor(capstoneId, capstone, all[capstoneId]), ...part } }))
    },
    discard,
    askBefore: (action: () => void, isLost: (draft: ReviewDraft) => boolean = () => true) => {
      const inDanger = unsent.filter(isLost)
      if (inDanger.length > 0) setAsking({ lost: inDanger, action })
      else action()
    },
    question: (
      <AdminConfirmDialog
        open={asking !== null || leavingTo !== null}
        onOpenChange={() => {
          setAsking(null)
          stay()
        }}
        title="Discard your review?"
        description={`Your feedback for ${lost.map((draft) => draft.learnerName).join(' and ')} was not sent. It will be lost.`}
        confirmLabel="Discard review"
        cancelLabel="Keep writing"
        tone="danger"
        onConfirm={() => {
          discard(lost)
          if (asking) asking.action()
          else if (leavingTo) router.push(leavingTo)
        }}
      />
    ),
  }
}

export type ReviewDrafts = ReturnType<typeof useReviewDrafts>
