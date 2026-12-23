import type { AdminTone } from '@/components/admin/ui/tones'

export type ContactStatus = 'new' | 'in_progress' | 'replied' | 'archived'

export interface ContactMessage {
  id: string
  userId: string | null
  name: string
  email: string
  subject: string
  topic: string
  message: string
  status: ContactStatus
  /** Sent straight to the support address instead of through the form. */
  isEmail: boolean
  notes: string
  createdAt: string
}

/** In the order a message goes through them. */
export const CONTACT_STATUSES: Record<ContactStatus, { label: string; tone: AdminTone; action: string }> = {
  new: { label: 'New', tone: 'info', action: 'Mark as new' },
  in_progress: { label: 'In progress', tone: 'warning', action: 'Mark in progress' },
  replied: { label: 'Replied', tone: 'success', action: 'Mark as replied' },
  archived: { label: 'Archived', tone: 'neutral', action: 'Archive' },
}

const isContactStatus = (value: unknown): value is ContactStatus => typeof value === 'string' && value in CONTACT_STATUSES

/** One database row. A status this console does not know counts as new, so nobody overlooks it. */
export function toContactMessage(row: Record<string, unknown>): ContactMessage {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    name: String(row.name || 'No name'),
    email: String(row.email || ''),
    subject: String(row.subject || 'No subject'),
    topic: String(row.category || 'general'),
    message: String(row.message || ''),
    status: isContactStatus(row.status) ? row.status : 'new',
    isEmail: row.source === 'inbound_email',
    notes: String(row.admin_notes || ''),
    createdAt: String(row.created_at || ''),
  }
}

/** Unread first, then newest first. */
export function sortForReading(messages: readonly ContactMessage[]): ContactMessage[] {
  const isRead = ({ status }: ContactMessage) => Number(status !== 'new')
  return [...messages].sort((a, b) => isRead(a) - isRead(b) || b.createdAt.localeCompare(a.createdAt))
}

/** Opens a reply in the owner's own mail program. */
export function replyHref({ email, subject }: ContactMessage): string {
  const title = /^re:/i.test(subject) ? subject : `Re: ${subject}`
  return `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(title)}`
}
