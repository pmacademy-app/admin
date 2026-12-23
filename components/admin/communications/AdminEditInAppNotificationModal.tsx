'use client'

import * as React from 'react'
import { DateTimeField, readFutureTime } from '@/components/admin/communications/DateTimeField'
import {
  checkNoteContent,
  noteContentBody,
  NoteContentFields,
  type NoteContent,
  type NoteField,
} from '@/components/admin/communications/InAppFields'
import { NOTE_ROUTE } from '@/components/admin/communications/NoteSendDialog'
import { people } from '@/components/admin/communications/send-problem'
import type { FormErrors } from '@/components/admin/communications/SendWizard'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import { apiPatch } from '@/lib/api/client'
import type { InAppBroadcastItem, InAppCategory } from '@/lib/admin/in-app-manager-service'
import { toDateTimeLocalValue } from '@/lib/admin/format'

function EditForm({
  note,
  onClose,
  onSaved,
}: {
  note: InAppBroadcastItem
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [content, setContent] = React.useState<NoteContent>({
    title: note.title,
    body: note.body,
    category: note.category as InAppCategory,
    priority: note.priority,
    link: note.actionUrl ?? '',
  })
  const storedTime = toDateTimeLocalValue(note.scheduledAt)
  const [time, setTime] = React.useState(storedTime)
  const [errors, setErrors] = React.useState<FormErrors<NoteField | 'time'>>({})
  const [failure, setFailure] = React.useState<string | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const { formRef, showProblem } = useShowProblem()

  const isTimed = note.status === 'scheduled' || note.status === 'paused'
  const isWaiting = isTimed || note.status === 'draft'
  const isDelivered = note.totalDelivered > 0

  const save = async () => {
    const found: FormErrors<NoteField | 'time'> = checkNoteContent(content)
    const isMoved = isTimed && time !== storedTime
    const moved = isMoved ? readFutureTime(time) : null
    if (moved?.error) found.time = moved.error
    setErrors(found)
    if (Object.keys(found).length > 0) return showProblem()
    if (isSaving) return

    setIsSaving(true)
    setFailure(null)
    const result = await apiPatch<unknown>(`${NOTE_ROUTE}/${note.id}`, {
      ...noteContentBody(content),
      ...(moved?.iso ? { scheduledAt: moved.iso } : {}),
      // Not once it is going out: the server can save it, fail to update the inboxes and ask for a second save.
      ...(isWaiting ? { expectedUpdatedAt: note.updatedAt } : {}),
    })
    setIsSaving(false)
    if (!result.ok) {
      setFailure(result.error.message)
      showProblem()
      return
    }
    onSaved(isDelivered ? `Saved. ${people(note.totalDelivered)} now see the new text.` : 'Changes saved.')
    onClose()
  }

  return (
    <AdminModal
      open
      onClose={onClose}
      bodyRef={formRef}
      busy={isSaving}
      title={isDelivered ? 'Correct this note' : 'Edit note'}
      footer={
        <>
          <AdminButton disabled={isSaving} onClick={onClose}>
            Cancel
          </AdminButton>
          <AdminButton variant="primary" busy={isSaving} onClick={() => void save()}>
            Save changes
          </AdminButton>
        </>
      }
    >
      {isDelivered && (
        <AdminAlert
          variant="warning"
          title={`${people(note.totalDelivered)} already have this note`}
          description="Saving changes the text in their inbox. They are not told about it again."
        />
      )}
      {failure && <AdminAlert variant="danger" announce title={failure} />}
      <NoteContentFields
        note={content}
        errors={errors}
        onChange={(changes) => {
          setContent((current) => ({ ...current, ...changes }))
          setErrors({})
        }}
      />
      {isTimed && (
        <DateTimeField
          label="Goes out on"
          value={time}
          onValueChange={setTime}
          hint={note.status === 'paused' ? 'It stays paused until you resume it.' : undefined}
          error={errors.time}
          required
        />
      )}
    </AdminModal>
  )
}

export interface AdminEditInAppNotificationModalProps {
  /** The note to edit, or `null` for closed. */
  note: InAppBroadcastItem | null
  onClose: () => void
  onSaved: (message: string) => void
}

/** Changes the text of a note, and the time of a scheduled one. */
export function AdminEditInAppNotificationModal({ note, ...form }: AdminEditInAppNotificationModalProps) {
  return note && <EditForm key={note.id} note={note} {...form} />
}
