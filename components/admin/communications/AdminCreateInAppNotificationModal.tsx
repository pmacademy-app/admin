'use client'

import * as React from 'react'
import {
  checkNoteAudience,
  checkNoteContent,
  EMPTY_NOTE,
  EVERYONE,
  NoteAudienceFields,
  noteAudienceBody,
  noteAudienceRequest,
  noteContentBody,
  NoteContentFields,
  type NoteAudience,
  type NoteContent,
  type NoteField,
} from '@/components/admin/communications/InAppFields'
import {
  executeNote,
  NOTE_CONSEQUENCE,
  NOTE_ROUTE,
  type SendableNote,
} from '@/components/admin/communications/NoteSendDialog'
import { SendWizard, type SendChannel } from '@/components/admin/communications/SendWizard'
import { apiPatch, apiPost, type ApiResult } from '@/lib/api/client'
import type { ExecuteInAppResult, InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'

type NoteForm = NoteContent & NoteAudience

const draftOf = (form: NoteForm) => ({ ...noteContentBody(form), ...noteAudienceBody(form) })

/**
 * The server answers a repeated request with the note it already made. One that is past its draft
 * state was made on purpose earlier, so it must not be reported as saved or sent now.
 */
async function createNote(body: object): Promise<ApiResult<string>> {
  const result = await apiPost<{ item: InAppBroadcastItem }>(NOTE_ROUTE, body)
  if (!result.ok) return result
  const { id, status } = result.data.item
  if (status === 'draft') return { ...result, data: id }
  return {
    ok: false,
    error: {
      kind: 'contract',
      code: 'ALREADY_MADE',
      status: result.status,
      message: `You made this exact note a few minutes ago and it is already ${status}. Nothing was sent now. Find it in the list, or change the text to send a new one.`,
    },
  }
}

const CHANNEL: SendChannel<NoteForm, NoteField, ExecuteInAppResult> = {
  title: 'New in-app note',
  description: 'A message in the inbox on the learner site. No email is sent.',
  noun: 'note',
  route: NOTE_ROUTE,
  emptyForm: { ...EMPTY_NOTE, ...EVERYONE },
  check: (step, form) => (step === 0 ? checkNoteContent(form) : checkNoteAudience(form)),
  draftOf,
  create: createNote,
  audienceOf: noteAudienceRequest,
  laterHint: 'For up to 200 people.',
  timeHint: 'The learner site sends the note within 5 minutes of this time.',
  sendConsequence: () => NOTE_CONSEQUENCE,
  scheduleConsequence: () =>
    'Who matches is worked out again at that time, so the number can still change a little. You can edit, pause or cancel it until then.',
  // SCHEDULE_LIMIT in lib/admin/in-app-manager-service.ts.
  scheduleLimit: 200,
  execute: executeNote,
  schedule: (id, scheduledAt) => apiPatch(`${NOTE_ROUTE}/${id}`, { scheduledAt }),
}

export interface AdminCreateInAppNotificationModalProps {
  open: boolean
  onClose: () => void
  onSent: (note: SendableNote, result: ExecuteInAppResult) => void
  /** A draft was saved, or a note was scheduled. */
  onSaved: (message: string) => void
  onContentChanged: () => void
}

/** Writes a new in-app note. Give it a new `key` for every new note. */
export function AdminCreateInAppNotificationModal({ onSent, ...wizard }: AdminCreateInAppNotificationModalProps) {
  return (
    <SendWizard
      {...wizard}
      channel={CHANNEL}
      renderMessage={({ form, errors, onChange }) => <NoteContentFields note={form} errors={errors} onChange={onChange} />}
      renderPeople={({ form, errors, onChange }) => <NoteAudienceFields value={form} errors={errors} onChange={onChange} />}
      factsOf={(form) => [
        { label: 'Channel', value: 'In-app note' },
        { label: 'Title', value: form.title },
      ]}
      // The note is saved right before it is sent, so there is no older version to compare with.
      versionsOf={() => ({})}
      onSent={(id, form, result) =>
        onSent({ ...draftOf(form), id, status: result.status, totalDelivered: result.delivered }, result)
      }
    />
  )
}
