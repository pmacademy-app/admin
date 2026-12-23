'use client'

import React from 'react'
import { Send } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { emailName } from '@/components/admin/communications/automation-copy'
import { CONTACT_STATUSES } from '@/components/admin/communications/contact-message'
import { EMAIL_STATUSES } from '@/components/admin/communications/email-status'
import { SendProductionEmailModal } from '@/components/admin/communications/SendProductionEmailModal'
import { statusText } from '@/components/admin/moderation/moderation-status'
import { RecordList, RecordRow } from '@/components/admin/users/detail-rows'
import { formatDateTime, humanizeKey } from '@/lib/admin/format'
import type { AdminUserDetail } from '@/lib/admin/types'

/** The service reads this many of each kind. */
const READ_LIMIT = 20
const latest = (items: unknown[]) => items.length === READ_LIMIT && `Latest ${READ_LIMIT}`

/** In the words of the Communications page. */
function Status({ known, status }: { known: Parameters<typeof statusText>[0]; status: string }) {
  const { label, tone } = statusText(known, status)
  return <AdminStatusBadge status={status} label={label} tone={tone} />
}

export function UserMessagesTab({ user }: { user: AdminUserDetail }) {
  const { emails, notifications, contacts } = user.communications
  const [sending, setSending] = React.useState(false)

  return (
    <>
      <AdminSection
        title="Emails to them"
        meta={latest(emails)}
        actions={
          <AdminButton size="sm" icon={Send} onClick={() => setSending(true)}>
            Send an email
          </AdminButton>
        }
      >
        {emails.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">No emails yet.</p>
        ) : (
          <RecordList>
            {emails.map((email) => (
              <RecordRow key={email.id} title={emailName(email.templateKey)}>
                <Status known={EMAIL_STATUSES} status={email.status} />
                {formatDateTime(email.createdAt)}
              </RecordRow>
            ))}
          </RecordList>
        )}
      </AdminSection>

      <AdminSection title="In-app notifications" meta={latest(notifications)}>
        {notifications.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">No notifications yet.</p>
        ) : (
          <RecordList>
            {notifications.map((notification) => (
              <RecordRow key={notification.id} title={notification.title} detail={humanizeKey(notification.category)}>
                {notification.isRead ? 'Read' : 'Not read'}
                <span>{formatDateTime(notification.createdAt)}</span>
              </RecordRow>
            ))}
          </RecordList>
        )}
      </AdminSection>

      <AdminSection title="Messages from them" meta={latest(contacts)}>
        {contacts.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">They have not written to us.</p>
        ) : (
          <RecordList>
            {contacts.map((contact) => (
              <RecordRow key={contact.id} title={contact.subject} detail={humanizeKey(contact.category)}>
                <Status known={CONTACT_STATUSES} status={contact.status} />
                {formatDateTime(contact.createdAt)}
              </RecordRow>
            ))}
          </RecordList>
        )}
      </AdminSection>

      <SendProductionEmailModal
        isOpen={sending}
        onClose={() => setSending(false)}
        targetUser={{ id: user.id, name: user.fullName, email: user.email }}
      />
    </>
  )
}
