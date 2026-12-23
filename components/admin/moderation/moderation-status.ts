import type { AdminFilterOption } from '@/components/admin/ui/AdminFilterGroup'
import type { AdminTone } from '@/components/admin/ui/tones'
import { computeReviewAge } from '@/lib/admin/capstone-review-aging'
import { formatDate, humanizeKey, pluralize } from '@/lib/admin/format'

export const MODERATION_TABS = ['testimonials', 'feedback', 'capstones', 'portfolios', 'fellow-requests'] as const
export type ModerationTab = (typeof MODERATION_TABS)[number]

/**
 * The status filter of each list. The first option is what a list opens on: the items that wait
 * for a decision, so the list matches the count on its tab.
 */
export const STATUS_OPTIONS: Record<ModerationTab, ReadonlyArray<AdminFilterOption<string>>> = {
  testimonials: [
    { value: 'pending', label: 'Waiting' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'all', label: 'All' },
  ],
  feedback: [
    { value: 'new', label: 'New' },
    { value: 'reviewed', label: 'Reviewed' },
    { value: 'planned', label: 'Planned' },
    { value: 'resolved', label: 'Resolved' },
    { value: 'dismissed', label: 'Dismissed' },
    { value: 'all', label: 'All' },
  ],
  capstones: [
    { value: 'submitted', label: 'Waiting' },
    { value: 'reviewed', label: 'Reviewed' },
    { value: 'draft', label: 'Drafts' },
    { value: 'all', label: 'All' },
  ],
  portfolios: [
    { value: 'pending', label: 'To check' },
    { value: 'verified', label: 'Fellows' },
    { value: 'all', label: 'All public' },
  ],
  'fellow-requests': [
    { value: 'pending', label: 'Waiting' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Declined' },
    { value: 'all', label: 'All' },
  ],
}

/** The status a list shows for what the address says. Anything unknown is the first option. */
export function shownStatus(tab: ModerationTab, status: string | null | undefined): string {
  const options = STATUS_OPTIONS[tab]
  return options.some((option) => option.value === status) ? (status as string) : options[0].value
}

export interface StatusText {
  label: string
  tone: AdminTone
}

/**
 * A reviewed capstone is public or it is not; the database has no separate "rejected". A public one
 * without a page is approved, but its owner keeps the whole portfolio private.
 */
export function capstoneStatus(capstone: { status: string; isPublic: boolean; publicPath: string | null }): StatusText {
  if (capstone.status === 'submitted') return { label: 'Waiting for review', tone: 'warning' }
  if (capstone.status !== 'reviewed') return { label: 'Draft', tone: 'neutral' }
  if (!capstone.isPublic) return { label: 'Kept private', tone: 'neutral' }
  return { label: capstone.publicPath ? 'Published' : 'Approved', tone: 'success' }
}

/** How long the learner has waited, or waited in the end. Not a promise or a deadline. */
export function capstoneWait(capstone: { status: string; submittedAt: string; reviewedAt: string | null }): string {
  if (capstone.status === 'draft') return 'Not sent yet'
  // A new version keeps the date of its last review until it is reviewed again.
  const { days, awaitingReview } = computeReviewAge(
    capstone.submittedAt,
    capstone.status === 'submitted' ? null : capstone.reviewedAt
  )
  if (awaitingReview) return days === 0 ? 'Sent today' : `Waiting ${pluralize(days, 'day')}`
  return days === 0 ? 'Reviewed the same day' : `Reviewed after ${pluralize(days, 'day')}`
}

export const TESTIMONIAL_STATUS: Record<string, StatusText> = {
  pending: { label: 'Waiting for review', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'neutral' },
}

export const FEEDBACK_STATUS: Record<string, StatusText> = {
  new: { label: 'New', tone: 'warning' },
  reviewed: { label: 'Reviewed', tone: 'info' },
  planned: { label: 'Planned', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'success' },
  dismissed: { label: 'Dismissed', tone: 'neutral' },
}

/** The database says "rejected"; the console and the learner read "declined". */
export const FELLOW_REQUEST_STATUS: Record<string, StatusText> = {
  pending: { label: 'Waiting for review', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Declined', tone: 'neutral' },
}

/** Older rows can hold a status that is no longer offered. */
export function statusText(known: Record<string, StatusText>, status: string): StatusText {
  return known[status] ?? { label: humanizeKey(status), tone: 'neutral' }
}

const FEEDBACK_SOURCES: Record<string, string> = {
  usage_1hr: 'After an hour of learning',
  module_completion: 'After a module',
  capstone_submission: 'After a capstone',
  lesson_feedback: 'On a lesson',
  reviews_page_manual: 'On the reviews page',
  user_submitted: 'On their own',
  manual: 'On their own',
}

/** Where the learner was when they were asked. */
export const feedbackSource = (key: string) => FEEDBACK_SOURCES[key] ?? humanizeKey(key)

/** In place of a name, an email or an account that could not be read. It says nothing about them. */
export const NAME_UNKNOWN = 'Name could not be loaded'
export const EMAIL_UNKNOWN = 'Email could not be loaded'

/** The learner replaced the version a review was written for. */
export const newerVersionText = (submittedAt: string) => ({
  title: 'The learner sent a newer version',
  description: `It arrived on ${formatDate(submittedAt)} and is shown here now. Read it, then decide. What you filled in is still here. It was not sent.`,
})

/** Why a review was not saved, from what the server says the capstone is now. */
export function capstoneConflictText(current: CapstoneNow | undefined): { title: string; description: string } {
  if (current?.status === 'submitted') return newerVersionText(current.submittedAt)
  if (current?.status === 'reviewed') {
    const when = current.reviewedAt ? ` on ${formatDate(current.reviewedAt)}` : ''
    return {
      title: `This was already reviewed${when}`,
      description: `It is ${current.isPublic ? 'approved and public' : 'private'} now. Your review was not saved.`,
    }
  }
  return { title: 'This capstone changed', description: 'Your review was not saved. Check it again, then decide.' }
}

/** What a 409 from the review route says about the capstone. */
export interface CapstoneNow {
  status: string
  isPublic: boolean
  submittedAt: string
  reviewedAt: string | null
}
