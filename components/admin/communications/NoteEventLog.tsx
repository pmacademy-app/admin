'use client'

import * as React from 'react'
import { describeSkip } from '@/components/admin/communications/activity-text'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminNotificationEventItem } from '@/lib/admin/communications-service'
import { formatDateTime, humanizeKey } from '@/lib/admin/format'

const SHOWN_AT_FIRST = 10

const CHANNELS: Record<string, string> = { email: 'Email', in_app: 'In-app note', push: 'Push' }

const COLUMNS: Column<AdminNotificationEventItem>[] = [
  {
    header: 'What happened',
    cell: (event) => <span className="font-medium text-admin-fg">{humanizeKey(event.eventType)}</span>,
  },
  {
    header: 'Result',
    cell: (event) =>
      event.skippedReason ? (
        <div className="space-y-1">
          <AdminStatusBadge status="skipped" label="Not sent" tone="neutral" />
          <p className="text-admin-fg-muted">{describeSkip(event.skippedReason)}</p>
        </div>
      ) : (
        <span className="text-admin-fg">
          {event.channelsNotified.map((channel) => CHANNELS[channel] ?? humanizeKey(channel)).join(', ') || 'No message'}
        </span>
      ),
  },
  {
    header: 'When',
    cell: (event) => <span className="tabular-nums text-admin-fg-muted">{formatDateTime(event.createdAt)}</span>,
  },
]

/** What the learner site sent, or held back, by itself after something a learner did. */
export function NoteEventLog({ events }: { events: AdminNotificationEventItem[] | null }) {
  const [showAll, setShowAll] = React.useState(false)
  const hasMore = !showAll && events !== null && events.length > SHOWN_AT_FIRST

  return (
    <AdminSection
      title="Sent by the learner site"
      description="The last 50 times something a learner did could have sent them a message."
    >
      {events ? (
        <AdminDataTable
          label="Messages after something a learner did"
          columns={COLUMNS}
          data={hasMore ? events.slice(0, SHOWN_AT_FIRST) : events}
          keyExtractor={(event) => event.id}
          emptyTitle="Nothing yet"
          emptyDescription="When a learner finishes a lesson or earns a badge, the message they get for it is listed here."
        />
      ) : (
        <AdminLoadWarning message="This list could not be loaded." />
      )}
      {hasMore && (
        <AdminButton size="sm" onClick={() => setShowAll(true)}>
          Show all {events.length}
        </AdminButton>
      )}
    </AdminSection>
  )
}
