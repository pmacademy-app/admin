import type { AdminTone } from '@/components/admin/ui/tones'
import type { AnnouncementType, SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import { formatDateTime } from '@/lib/admin/format'

export type AnnouncementState = 'live' | 'due' | 'scheduled' | 'draft' | 'paused' | 'ended'

/**
 * What learners see now. The stored status alone does not say it: a live announcement whose end
 * has passed is hidden, and a scheduled one stays hidden after its time until the learner site's
 * next run publishes it.
 */
export function announcementState(item: SystemAnnouncementItem, now: number): AnnouncementState {
  const hasEnded = item.expiresAt !== null && Date.parse(item.expiresAt) <= now
  switch (item.status) {
    case 'active':
      return hasEnded ? 'ended' : 'live'
    case 'scheduled':
      return item.scheduledAt && Date.parse(item.scheduledAt) <= now ? 'due' : 'scheduled'
    case 'expired':
      return 'ended'
    default:
      return item.status
  }
}

export const ANNOUNCEMENT_STATES: Record<AnnouncementState, { label: string; tone: AdminTone }> = {
  live: { label: 'Live', tone: 'success' },
  due: { label: 'Due now', tone: 'warning' },
  scheduled: { label: 'Scheduled', tone: 'warning' },
  draft: { label: 'Draft', tone: 'neutral' },
  paused: { label: 'Hidden', tone: 'neutral' },
  ended: { label: 'Ended', tone: 'neutral' },
}

export function describeAnnouncementTime(item: SystemAnnouncementItem, state: AnnouncementState): string {
  switch (state) {
    case 'due':
      return `Planned for ${formatDateTime(item.scheduledAt)}. Nobody sees it yet.`
    case 'scheduled':
      return `Planned for ${formatDateTime(item.scheduledAt)}. It goes live by itself.`
    case 'live':
      return item.expiresAt ? `Until ${formatDateTime(item.expiresAt)}` : 'Until you hide it'
    case 'ended':
      return item.expiresAt ? `Ended ${formatDateTime(item.expiresAt)}` : 'No longer shown'
    case 'paused':
      return 'Learners do not see it'
    case 'draft':
      return `Created ${formatDateTime(item.createdAt)}`
  }
}

export const ANNOUNCEMENT_TYPES: Record<AnnouncementType, { label: string; tone: AdminTone }> = {
  info: { label: 'Information', tone: 'info' },
  success: { label: 'Good news', tone: 'success' },
  warning: { label: 'Warning', tone: 'warning' },
  critical: { label: 'Critical', tone: 'danger' },
}
