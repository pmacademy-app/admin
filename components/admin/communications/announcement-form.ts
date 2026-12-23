import { readFutureTime } from '@/components/admin/communications/DateTimeField'
import type { SelectedUser } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import type {
  AnnouncementStatus,
  AnnouncementTarget,
  AnnouncementType,
  SystemAnnouncementItem,
} from '@/lib/admin/announcements-service'
import { toDateTimeLocalValue } from '@/lib/admin/format'

/** `keep` leaves one that is live, hidden or over the way it is. */
export type AnnouncementTiming = 'now' | 'later' | 'draft' | 'keep'

export interface AnnouncementForm {
  title: string
  content: string
  type: AnnouncementType
  audience: AnnouncementTarget
  person: SelectedUser[]
  cohortId: string
  linkUrl: string
  linkText: string
  dismissible: boolean
  priority: string
  timing: AnnouncementTiming
  /** Values of datetime-local fields. */
  startsAt: string
  endsAt: string
}

export type AnnouncementErrors = Partial<
  Record<'title' | 'content' | 'person' | 'cohortId' | 'linkUrl' | 'priority' | 'startsAt' | 'endsAt', string>
>

export function toAnnouncementForm(item: SystemAnnouncementItem | null): AnnouncementForm {
  return {
    title: item?.title ?? '',
    content: item?.content ?? '',
    type: item?.type ?? 'info',
    audience: item?.targetAudience ?? 'all',
    // Only the id is stored, so there is no name to show for the person.
    person: item?.targetUserId ? [{ id: item.targetUserId, name: `Learner ${item.targetUserId.slice(0, 8)}` }] : [],
    cohortId: item?.targetCohortId ?? '',
    linkUrl: item?.linkUrl ?? '',
    linkText: item?.linkText ?? '',
    dismissible: item?.dismissible ?? true,
    priority: String(item?.priority ?? 1),
    timing: item?.status === 'scheduled' ? 'later' : !item || item.status === 'draft' ? 'draft' : 'keep',
    startsAt: toDateTimeLocalValue(item?.scheduledAt),
    endsAt: toDateTimeLocalValue(item?.expiresAt),
  }
}

/** A stored date may have passed since. Only a new one has to lie ahead. */
function checkTimes(form: AnnouncementForm, original: AnnouncementForm): AnnouncementErrors {
  const errors: AnnouncementErrors = {}
  const isLater = form.timing === 'later'
  if (isLater && (!form.startsAt || form.startsAt !== original.startsAt)) {
    const { error } = readFutureTime(form.startsAt)
    if (error) errors.startsAt = error
  }
  if (form.endsAt && (form.endsAt !== original.endsAt || form.timing === 'now')) {
    const { error } = readFutureTime(form.endsAt)
    if (error) errors.endsAt = error
    else if (isLater && form.endsAt <= form.startsAt) errors.endsAt = 'The end has to be after the start.'
  }
  return errors
}

export function checkAnnouncement(form: AnnouncementForm, original: AnnouncementForm): AnnouncementErrors {
  const errors = checkTimes(form, original)
  if (!form.title.trim()) errors.title = 'Add a title.'
  if (!form.content.trim()) errors.content = 'Add a message.'
  if (form.audience === 'individual' && form.person.length === 0) errors.person = 'Pick the person who should see it.'
  if (form.audience === 'cohort' && !form.cohortId.trim()) errors.cohortId = 'Paste the ID of the cohort.'
  if (form.linkUrl.trim() && !/^(\/(?![/\\])|https:\/\/)/i.test(form.linkUrl.trim())) {
    errors.linkUrl = 'Start with / for a page on the learner site, or with https://'
  }
  const priority = Number(form.priority)
  if (!Number.isInteger(priority) || priority < 1 || priority > 100) errors.priority = 'Use a whole number from 1 to 100.'
  return errors
}

const STATUS_OF: Record<Exclude<AnnouncementTiming, 'keep'>, AnnouncementStatus> = {
  now: 'active',
  later: 'scheduled',
  draft: 'draft',
}

/** The field has no seconds, so a time that was not touched is left out instead of rounded. */
function changedTime(value: string, before: string): string | null | undefined {
  if (value === before) return undefined
  return value ? new Date(value).toISOString() : null
}

/** The form the way the routes take it. */
export function announcementBody(form: AnnouncementForm, original: AnnouncementForm) {
  const content = {
    title: form.title.trim(),
    content: form.content.trim(),
    type: form.type,
    targetAudience: form.audience,
    targetUserId: form.audience === 'individual' ? (form.person[0]?.id ?? null) : null,
    targetCohortId: form.audience === 'cohort' ? form.cohortId.trim() : null,
    linkUrl: form.linkUrl.trim() || null,
    linkText: form.linkText.trim() || null,
    dismissible: form.dismissible,
    priority: Number(form.priority),
    expiresAt: changedTime(form.endsAt, original.endsAt),
  }
  if (form.timing === 'keep') return content
  return {
    ...content,
    status: STATUS_OF[form.timing],
    scheduledAt: form.timing === 'later' ? changedTime(form.startsAt, original.startsAt) : null,
  }
}
