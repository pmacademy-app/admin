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
  readNote,
  type SendableNote,
} from '@/components/admin/communications/NoteSendDialog'
import { SendWizard, type SendChannel } from '@/components/admin/communications/SendWizard'
import type { SavedDraft } from '@/components/admin/communications/use-saved-draft'
import { apiPatch, apiPost, type ApiResult } from '@/lib/api/client'
import type { ExecuteInAppResult, InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'

type NoteForm = NoteContent & NoteAudience

const draftOf = (form: NoteForm) => ({ ...noteContentBody(form), ...noteAudienceBody(form) })

/** The same text for the same content. The database gives the keys of the filters back in its own order. */
const fingerprint = (content: object) =>
  JSON.stringify(content, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort()) : value
  )

const holdsContent = (item: InAppBroadcastItem, body: object) =>
  fingerprint(Object.fromEntries(Object.keys(body).map((key) => [key, item[key as keyof InAppBroadcastItem]]))) ===
  fingerprint(body)

/**
 * The server answers a repeated request with the note it already made. That one can be sent, or
 * edited since, so it must not be reported as saved now, and never go out instead of this one.
 */
function savedNote(result: ApiResult<{ item: InAppBroadcastItem }>, body: object): ApiResult<SavedDraft> {
  if (!result.ok) return result
  const { item } = result.data
  if (item.status === 'draft' && holdsContent(item, body)) {
    return { ...result, data: { id: item.id, updatedAt: item.updatedAt } }
  }
  const message =
    item.status === 'draft'
      ? 'A note with this text was made a few minutes ago, and it has been edited since. Nothing was sent. Use that one from the list, or change the text here.'
      : `You made this exact note a few minutes ago and it is already ${item.status}. Nothing was sent now. Find it in the list, or change the text to send a new one.`
  return { ok: false, error: { kind: 'contract', code: 'ALREADY_MADE', status: result.status, message } }
}

const CHANNEL: SendChannel<NoteForm, NoteField, ExecuteInAppResult, InAppBroadcastItem> = {
  title: 'New in-app note',
  description: 'A message in the inbox on the learner site. No email is sent.',
  noun: 'note',
  emptyForm: { ...EMPTY_NOTE, ...EVERYONE },
  check: (step, form) => (step === 0 ? checkNoteContent(form) : checkNoteAudience(form)),
  draftOf,
  create: async (body) => savedNote(await apiPost(NOTE_ROUTE, body), body),
  update: async (id, body) => savedNote(await apiPatch(`${NOTE_ROUTE}/${id}`, body), body),
  read: readNote,
  scheduledAtOf: ({ scheduledAt }) => scheduledAt,
  audienceOf: noteAudienceRequest,
  laterHint: 'For up to 200 people.',
  timeHint: 'The learner site sends the note within 5 minutes of this time.',
  sendConsequence: () => NOTE_CONSEQUENCE,
  scheduleConsequence: () =>
    'Who matches is worked out again at that time, so the number can still change a little. You can edit, pause or cancel it until then.',
  // SCHEDULE_LIMIT in lib/admin/in-app-manager-service.ts.
  scheduleLimit: 200,
  execute: executeNote,
  schedule: (id, scheduledAt, { expectedCount, expectedUpdatedAt }) =>
    apiPatch(`${NOTE_ROUTE}/${id}`, { scheduledAt, expectedCount, expectedUpdatedAt }),
}

export interface AdminCreateInAppNotificationModalProps {
  open: boolean
  onClose: () => void
  onSent: (note: SendableNote, result: ExecuteInAppResult) => void
  /** It is on its way or over, although the answer did not say so. */
  onMoved: (note: InAppBroadcastItem) => void
  /** Closed without knowing whether it went out. */
  onUnsure: (message: string) => void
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
        { label: 'Text', value: form.body },
      ]}
      versionsOf={() => ({})}
      onSent={(id, form, result) =>
        onSent({ ...draftOf(form), id, status: result.status, totalDelivered: result.delivered }, result)
      }
    />
  )
}
