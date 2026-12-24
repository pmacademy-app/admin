import type { AdminFeedbackItem } from '@/components/admin/moderation/FeedbackListView'
import type { TestimonialItem } from '@/lib/admin/feedback-service'
import type { AdminFellowRequestItem } from '@/lib/admin/fellow-request-service'
import type { ModerationCapstoneRow, ModerationPortfolioRow } from '@/lib/admin/moderation-service'

/** One row of every moderation list, with only what a test cares about spelled out. */

export const capstone = (id: string, over: Partial<ModerationCapstoneRow> = {}): ModerationCapstoneRow => ({
  id,
  userId: `u-${id}`,
  learnerName: `Learner ${id}`,
  moduleSlug: 'foundations',
  briefVersion: 1,
  moduleTitle: 'Foundations',
  capstoneTitle: `Capstone ${id}`,
  content: `Work ${id}`,
  wordCount: 1200,
  status: 'submitted',
  isPublic: false,
  submittedAt: '2026-01-01T00:00:00Z',
  reviewedAt: null,
  username: null,
  portfolioPublic: false,
  publicPath: null,
  ...over,
})

export const portfolio = (id: string, over: Partial<ModerationPortfolioRow> = {}): ModerationPortfolioRow => ({
  userId: id,
  learnerName: `Person ${id}`,
  username: `p${id}`,
  email: `${id}@example.test`,
  avatarUrl: null,
  bio: null,
  isPublic: true,
  isFellow: false,
  capstoneCount: 1,
  joinedAt: '2026-01-01T00:00:00Z',
  ...over,
})

export const fellowRequest = (id: string, over: Partial<AdminFellowRequestItem> = {}): AdminFellowRequestItem => ({
  id,
  userId: `u-${id}`,
  userName: `Learner ${id}`,
  username: `l${id}`,
  email: `${id}@example.test`,
  status: 'pending',
  requestedAt: '2026-04-01T00:00:00Z',
  reviewedBy: null,
  reviewedAt: null,
  rejectionReason: null,
  isEligible: true,
  isPortfolioPublic: true,
  readinessCompletedCount: 4,
  readinessTotalCount: 4,
  isFellow: false,
  history: [],
  ...over,
})

export const testimonial = (id: string, over: Partial<TestimonialItem> = {}): TestimonialItem => ({
  id,
  userId: `u-${id}`,
  authorName: `Author ${id}`,
  authorRole: 'Learner',
  sourceEvent: 'module_completion',
  content: `Quote ${id}`,
  status: 'pending',
  isPublished: false,
  reviewedBy: null,
  reviewedAt: null,
  createdAt: '2026-04-01T00:00:00Z',
  ...over,
})

export const feedback = (id: string, over: Partial<AdminFeedbackItem> = {}): AdminFeedbackItem => ({
  id,
  userId: `u-${id}`,
  authorName: `Author ${id}`,
  authorEmail: `${id}@example.test`,
  userExists: true,
  category: 'bug',
  sourceEvent: 'usage_1hr',
  content: `Note ${id}`,
  rating: null,
  status: 'new',
  createdAt: '2026-04-01T00:00:00Z',
  ...over,
})

export const pageOf = <T>(
  items: T[],
  over: Partial<{ total: number; page: number; failed: boolean }> = {}
): { items: T[]; total: number; page: number; pageSize: number; failed: boolean } => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  failed: false,
  ...over,
})
