/**
 * Who can open a capstone, and what a decision does to that. A capstone does not wait for its
 * review: the learner site shows it as soon as it is sent, if the learner has a public portfolio
 * and did not keep it private.
 */

export type CapstoneDecision = 'approve' | 'request_changes' | 'reject'

export interface CapstoneReach {
  /** Anyone can open it now. Null when the learner could not be looked up. */
  isLive: boolean | null
  /** The learner has a public portfolio that could show it. Null when that is unknown. */
  hasPortfolio: boolean | null
}

export function capstoneReach(capstone: {
  status: string
  isPublic: boolean
  portfolioPublic: boolean
  username: string | null
  learnerLookupFailed?: boolean
}): CapstoneReach {
  // The server sends "private" and no username when the lookup failed. That is not an answer.
  const hasPortfolio = capstone.learnerLookupFailed ? null : capstone.portfolioPublic && capstone.username !== null
  return { isLive: capstone.isPublic && capstone.status !== 'draft' ? hasPortfolio : false, hasPortfolio }
}

const PORTFOLIO_UNKNOWN = 'Their portfolio settings could not be loaded.'

export function reachText({ isLive, hasPortfolio }: CapstoneReach): string {
  if (isLive) return 'It is public now. Anyone can open it on their portfolio.'
  if (isLive === null) return `It may be public now. ${PORTFOLIO_UNKNOWN}`
  if (hasPortfolio === null) return `It is private now. ${PORTFOLIO_UNKNOWN}`
  return hasPortfolio
    ? 'It is private now. Their portfolio does not show it.'
    : 'Only the learner can see it. They have no public portfolio.'
}

export const DECISION_LABEL: Record<Exclude<CapstoneDecision, 'approve'>, string> = {
  request_changes: 'Ask for changes',
  reject: 'Reject',
}

/** "Approve and publish" only where approving is what makes it public. */
export const approveLabel = ({ isLive, hasPortfolio }: CapstoneReach) =>
  isLive === false && hasPortfolio ? 'Approve and publish' : 'Approve'

/** Finishes the sentence that starts with the label of the button. */
export function decisionEffect(decision: CapstoneDecision, { isLive, hasPortfolio }: CapstoneReach): string {
  if (decision === 'approve') {
    if (isLive) return 'keeps it public.'
    if (isLive === null) return 'leaves it public if their portfolio is public.'
    if (hasPortfolio === null) return 'publishes it if their portfolio is public.'
    return hasPortfolio ? 'publishes it on their portfolio.' : 'shows it on their public portfolio once they have one.'
  }
  const effect =
    isLive === false ? 'keeps it private.' : isLive ? 'takes it down.' : 'takes it down if it is public.'
  if (decision === 'reject') return `${effect} They can still send a new version.`
  return hasPortfolio === false ? effect : `${effect} A new version can be public as soon as they send it.`
}

/** What to ask before a decision is saved. Null when it does not change what anyone can see. */
export function decisionQuestion(
  decision: CapstoneDecision,
  { isLive, hasPortfolio }: CapstoneReach
): { title: string; description: string } | null {
  if (decision === 'approve') {
    if (isLive !== false || hasPortfolio === false) return null
    return hasPortfolio
      ? {
          title: 'Approve and publish?',
          description: 'It is private now. This puts it on their portfolio, where anyone can open it.',
        }
      : {
          title: 'Approve this capstone?',
          description: `It is private now. This makes it public if their portfolio is public. ${PORTFOLIO_UNKNOWN}`,
        }
  }
  const effect = isLive
    ? 'It is public now. This takes it off their portfolio.'
    : isLive === null
      ? 'It may be public now. This takes it off their portfolio if it is there.'
      : 'It stays private.'
  return {
    title: decision === 'reject' ? 'Reject this capstone?' : 'Ask for changes?',
    description: `${effect} The learner gets your feedback and can send a new version.`,
  }
}

export interface SavedDecision {
  feedbackStored: boolean
  /** False when the learner site was not told, so it can show the old page for up to an hour. */
  learnerCachePurged: boolean
}

/** The learner site still shows what anyone could see before the decision. */
const isStale = (decision: CapstoneDecision, reach: CapstoneReach, saved: SavedDecision) =>
  saved.learnerCachePurged === false && (decision === 'approve' ? reach.hasPortfolio : reach.isLive) !== false

export function decisionDone(
  decision: CapstoneDecision,
  name: string,
  reach: CapstoneReach,
  saved: SavedDecision
): string {
  const { isLive, hasPortfolio } = reach
  const done = {
    approve: `Approved ${name}’s capstone`,
    request_changes: `Asked ${name} for changes`,
    reject: `Rejected ${name}’s capstone`,
  }[decision]
  // `decisionProblem` says it when the page has not changed yet.
  if (isStale(decision, reach, saved)) return done
  if (decision === 'approve') {
    return hasPortfolio ? `${done}. ${isLive ? 'It stays public.' : 'It is public now.'}` : done
  }
  return `${done}. ${isLive ? 'It is no longer public.' : isLive === null ? 'It is private now.' : 'It stays private.'}`
}

/** What did not happen although the decision was saved. Null when all of it did. */
export function decisionProblem(
  decision: CapstoneDecision,
  reach: CapstoneReach,
  saved: SavedDecision
): { urgent: boolean; text: string } | null {
  const stale = isStale(decision, reach, saved)
  const problems = [
    saved.feedbackStored === false &&
      'The scores and feedback could not be stored, so the learner won’t see them on the capstone.',
    stale &&
      (decision === 'approve'
        ? 'Their public page can take up to an hour to change.'
        : 'Anyone can still open the public page for up to an hour.'),
  ].filter((problem) => problem !== false)
  return problems.length > 0 ? { urgent: stale && decision !== 'approve', text: problems.join(' ') } : null
}
