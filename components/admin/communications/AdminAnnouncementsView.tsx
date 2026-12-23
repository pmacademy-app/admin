'use client'

import * as React from 'react'
import { Megaphone, Plus } from 'lucide-react'
import { AdminAnnouncementEditorModal } from '@/components/admin/communications/AdminAnnouncementEditorModal'
import {
  ANNOUNCEMENT_STATES,
  announcementState,
  describeAnnouncementTime,
  type AnnouncementState,
} from '@/components/admin/communications/announcement-state'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { apiDelete, apiPost } from '@/lib/api/client'
import type { AnnouncementTarget, SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import { formatDateTime, pluralize } from '@/lib/admin/format'

const ROUTE = '/api/admin/announcements'

const AUDIENCES: Record<AnnouncementTarget, string> = { all: 'Everyone', cohort: 'One cohort', individual: 'One person' }
const WHO_SEES: Record<AnnouncementTarget, string> = {
  all: 'Every learner sees it',
  cohort: 'Everyone in the chosen cohort sees it',
  individual: 'The person you picked sees it',
}

interface Question {
  item: SystemAnnouncementItem
  action: 'publish' | 'hide' | 'delete'
}

function questionText({ item, action }: Question) {
  if (action === 'publish') {
    const until = item.expiresAt ? `until ${formatDateTime(item.expiresAt)}` : 'until you hide it'
    return {
      title: 'Publish this announcement?',
      description: `“${item.title}” goes live now. ${WHO_SEES[item.targetAudience]} at the top of the learner site ${until}. No email is sent.`,
      confirmLabel: 'Publish now',
    }
  }
  if (action === 'hide') {
    return {
      title: 'Hide this announcement?',
      description: `“${item.title}” disappears from the learner site. You can publish it again later.`,
      confirmLabel: 'Hide',
    }
  }
  return {
    title: 'Delete this announcement?',
    description: `“${item.title}” disappears from the learner site and from this list. This cannot be undone.`,
    confirmLabel: 'Delete',
    tone: 'danger' as const,
  }
}

function DueAlert({ due }: { due: SystemAnnouncementItem[] }) {
  if (due.length === 0) return null
  return (
    <AdminAlert
      variant="warning"
      title={
        due.length === 1
          ? `“${due[0].title}” should go live any minute`
          : `${due.length} announcements should go live any minute`
      }
      description="The learner site publishes them within 5 minutes of their time. If it takes longer, publish it yourself."
    />
  )
}

export interface AdminAnnouncementsViewProps {
  /** `null` when the list could not be read. */
  announcements: SystemAnnouncementItem[] | null
  /** When the list was read. What is live or over is worked out for this moment. */
  loadedAt: string
}

export function AdminAnnouncementsView({ announcements, loadedAt }: AdminAnnouncementsViewProps) {
  const { toast } = useAdminToast()
  const { isPending, refresh } = useUrlParams()
  const [stateFilter, setStateFilter] = React.useState<AnnouncementState | ''>('')
  const [search, setSearch] = React.useState('')
  const [isEditing, setIsEditing] = React.useState(false)
  const [selected, setSelected] = React.useState<SystemAnnouncementItem | null>(null)
  const [question, setQuestion] = React.useState<Question | null>(null)

  if (!announcements) return <AdminErrorState title="The announcements could not be loaded" />

  const stateOf = (item: SystemAnnouncementItem) => announcementState(item, Date.parse(loadedAt))
  const query = search.trim().toLowerCase()
  const shown = announcements.filter(
    (item) =>
      (!stateFilter || stateOf(item) === stateFilter) && `${item.title} ${item.content}`.toLowerCase().includes(query)
  )

  const openEditor = (item: SystemAnnouncementItem | null) => {
    setSelected(item)
    setIsEditing(true)
  }
  const showSaved = (message: string) => {
    toast(message, 'success')
    refresh()
  }

  const run = async ({ item, action }: Question) => {
    const url = `${ROUTE}/${item.id}`
    const result =
      action === 'publish'
        ? await apiPost<{ message: string }>(`${url}/publish`, {})
        : action === 'hide'
          ? await apiPost<{ message: string }>(`${url}/pause`, { paused: true })
          : await apiDelete<{ message: string }>(url)
    if (result.ok) showSaved(result.data.message)
    return result
  }

  const newButton = (
    <AdminButton variant="primary" size="sm" icon={Plus} onClick={() => openEditor(null)}>
      New announcement
    </AdminButton>
  )

  const columns: Column<SystemAnnouncementItem>[] = [
    {
      header: 'Announcement',
      className: 'max-w-96',
      cell: (item) => (
        <div className="min-w-0">
          <p className="font-semibold text-admin-fg [overflow-wrap:anywhere]">{item.title}</p>
          <p className="line-clamp-2 text-xs font-normal text-admin-fg-muted">{item.content}</p>
        </div>
      ),
    },
    {
      header: 'Status',
      cell: (item) => {
        const state = stateOf(item)
        return (
          <div className="space-y-1">
            <AdminStatusBadge status={state} {...ANNOUNCEMENT_STATES[state]} />
            <p className="text-admin-fg-muted">{describeAnnouncementTime(item, state)}</p>
          </div>
        )
      },
    },
    { header: 'Who sees it', cell: (item) => <span className="text-admin-fg">{AUDIENCES[item.targetAudience]}</span> },
    {
      header: 'Actions',
      isActions: true,
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (item) => {
        const state = stateOf(item)
        return (
          <div className="flex flex-wrap justify-end gap-2">
            {state !== 'live' && state !== 'ended' && (
              <AdminButton
                size="sm"
                variant={state === 'due' ? 'primary' : 'secondary'}
                onClick={() => setQuestion({ item, action: 'publish' })}
              >
                Publish
              </AdminButton>
            )}
            {state === 'live' && (
              <AdminButton size="sm" onClick={() => setQuestion({ item, action: 'hide' })}>
                Hide
              </AdminButton>
            )}
            <AdminButton size="sm" variant="ghost" onClick={() => openEditor(item)}>
              Edit
            </AdminButton>
            <AdminButton size="sm" variant="ghost" onClick={() => setQuestion({ item, action: 'delete' })}>
              Delete
            </AdminButton>
          </div>
        )
      },
    },
  ]

  return (
    <div className="space-y-6">
      <DueAlert due={announcements.filter((item) => stateOf(item) === 'due')} />
      <AdminSection
        title="Announcements"
        description="Banners at the top of the learner site."
        meta={pluralize(announcements.length, 'announcement')}
        actions={newButton}
      >
        {announcements.length === 0 ? (
          <AdminEmptyState
            icon={Megaphone}
            title="No announcements yet"
            description="Use a banner for something everyone should see on their next visit, such as planned maintenance or a new course."
            action={newButton}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row">
              <AdminSearchInput
                value={search}
                onValueChange={setSearch}
                placeholder="Search title or text"
                aria-label="Search announcements"
                className="sm:w-72"
              />
              <AdminSelect
                aria-label="Status"
                value={stateFilter}
                onChange={(event) => setStateFilter(event.target.value as AnnouncementState | '')}
                className="sm:w-44"
              >
                <option value="">Any status</option>
                {Object.entries(ANNOUNCEMENT_STATES).map(([value, { label }]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>
            <AdminDataTable
              label="Announcements"
              columns={columns}
              data={shown}
              keyExtractor={(item) => item.id}
              loading={isPending}
              emptyTitle="No announcements match"
              emptyDescription="Change the search or the status."
            />
          </>
        )}
      </AdminSection>

      <AdminAnnouncementEditorModal
        open={isEditing}
        announcement={selected}
        onClose={() => setIsEditing(false)}
        onSaved={showSaved}
      />
      <AdminConfirmDialog
        open={question !== null}
        onOpenChange={(open) => !open && setQuestion(null)}
        {...(question ? questionText(question) : { title: '' })}
        onConfirm={async () => question && run(question)}
      />
    </div>
  )
}
