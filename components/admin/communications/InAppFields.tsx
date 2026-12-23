'use client'

import * as React from 'react'
import { AudienceFilters } from '@/components/admin/communications/AudienceFilters'
import { AudiencePreview } from '@/components/admin/communications/AudiencePreview'
import { RadioCards } from '@/components/admin/communications/Choices'
import type { FormErrors } from '@/components/admin/communications/SendWizard'
import type { AudienceRequest } from '@/components/admin/communications/use-audience'
import { AdminInput, AdminSelect, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminUserMultiSelectPicker, type SelectedUser } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import type { InAppAudienceType, InAppCategory, InAppPriorityLevel } from '@/lib/admin/in-app-manager-service'
import type { AdminUserFilters } from '@/lib/admin/types'

const CATEGORIES: ReadonlyArray<{ value: InAppCategory; label: string }> = [
  { value: 'announcement', label: 'Announcement' },
  { value: 'learning', label: 'Learning' },
  { value: 'achievements', label: 'Achievements' },
  { value: 'product_updates', label: 'Product update' },
  { value: 'security', label: 'Security and account' },
  { value: 'marketing', label: 'Marketing' },
]

const PRIORITIES: ReadonlyArray<{ value: InAppPriorityLevel; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
]

export interface NoteContent {
  title: string
  body: string
  category: InAppCategory
  priority: InAppPriorityLevel
  link: string
}

export type NoteField = 'title' | 'body' | 'link' | 'person' | 'cohortId'
type NoteErrors = FormErrors<NoteField>

export const EMPTY_NOTE: NoteContent = { title: '', body: '', category: 'announcement', priority: 'medium', link: '' }

export function checkNoteContent({ title, body, link }: NoteContent): NoteErrors {
  const errors: NoteErrors = {}
  if (!title.trim()) errors.title = 'Add a title.'
  if (!body.trim()) errors.body = 'Add a message.'
  if (link.trim() && !/^(\/(?![/\\])|https:\/\/)/i.test(link.trim())) {
    errors.link = 'Start with / for a page on the learner site, or with https://'
  }
  return errors
}

/** The content the way the routes take it. */
export const noteContentBody = (note: NoteContent) => ({
  title: note.title.trim(),
  body: note.body.trim(),
  category: note.category,
  priority: note.priority,
  actionUrl: note.link.trim() || null,
})

export function NoteContentFields({
  note,
  errors,
  onChange,
}: {
  note: NoteContent
  errors: NoteErrors
  onChange: (changes: Partial<NoteContent>) => void
}) {
  return (
    <>
      <AdminField label="Title" error={errors.title} required>
        <AdminInput
          value={note.title}
          onChange={(event) => onChange({ title: event.target.value })}
          maxLength={150}
          autoComplete="off"
          placeholder="A new capstone project is open"
        />
      </AdminField>
      <AdminField label="Message" hint="Plain text, up to 2,000 characters." error={errors.body} required>
        <AdminTextarea
          rows={4}
          value={note.body}
          onChange={(event) => onChange({ body: event.target.value })}
          maxLength={2000}
        />
      </AdminField>
      <AdminField
        label="Link"
        hint="Optional. Opens when someone taps the note, for example /academy."
        error={errors.link}
      >
        <AdminInput
          value={note.link}
          onChange={(event) => onChange({ link: event.target.value })}
          maxLength={300}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="/academy"
        />
      </AdminField>
      <div className="grid gap-4 sm:grid-cols-2">
        <AdminField label="Category" hint="People who turned a category off do not get the note.">
          <AdminSelect
            value={note.category}
            onChange={(event) => onChange({ category: event.target.value as InAppCategory })}
          >
            {CATEGORIES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </AdminSelect>
        </AdminField>
        <AdminField label="Priority" hint="Urgent notes are marked in the inbox.">
          <AdminSelect
            value={note.priority}
            onChange={(event) => onChange({ priority: event.target.value as InAppPriorityLevel })}
          >
            {PRIORITIES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </AdminSelect>
        </AdminField>
      </div>
    </>
  )
}

export interface NoteAudience {
  audience: InAppAudienceType
  person: SelectedUser[]
  cohortId: string
  filters: AdminUserFilters
}

export const EVERYONE: NoteAudience = { audience: 'all', person: [], cohortId: '', filters: {} }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function checkNoteAudience({ audience, person, cohortId }: NoteAudience): NoteErrors {
  if (audience === 'individual' && person.length === 0) return { person: 'Pick the person who should get it.' }
  if (audience === 'cohort' && !UUID.test(cohortId.trim())) {
    return { cohortId: 'Paste the full cohort ID. It has 36 characters.' }
  }
  return {}
}

/** The audience the way the routes take it. */
export const noteAudienceBody = ({ audience, person, cohortId, filters }: NoteAudience) => ({
  audience,
  targetUserId: audience === 'individual' ? (person[0]?.id ?? null) : null,
  targetCohortId: audience === 'cohort' ? cohortId.trim() || null : null,
  recipientFilters: audience === 'filtered' ? filters : {},
})

/** `null` until there is someone to count. */
export const noteAudienceRequest = (value: NoteAudience): AudienceRequest | null =>
  Object.keys(checkNoteAudience(value)).length > 0 ? null : { channel: 'in-app', ...noteAudienceBody(value) }

export function NoteAudienceFields({
  value,
  errors,
  onChange,
}: {
  value: NoteAudience
  errors: NoteErrors
  onChange: (changes: Partial<NoteAudience>) => void
}) {
  return (
    <>
      <RadioCards
        legend="Who should get it"
        className="sm:grid-cols-2"
        value={value.audience}
        onChange={(audience) => onChange({ audience })}
        options={[
          { value: 'all', label: 'Everyone', hint: 'Every account, admins included.' },
          { value: 'filtered', label: 'Everyone who matches', hint: 'You set the filters.' },
          { value: 'individual', label: 'One person', hint: 'Search and pick them.' },
          { value: 'cohort', label: 'One cohort', hint: 'You need the ID of the cohort.' },
        ]}
      />
      {value.audience === 'individual' && (
        <AdminField label="Person" error={errors.person} required>
          <AdminUserMultiSelectPicker
            singleSelect
            selectedUsers={value.person}
            onChange={(person) => onChange({ person })}
          />
        </AdminField>
      )}
      {value.audience === 'cohort' && (
        <AdminField label="Cohort ID" hint="Paste the ID from the database." error={errors.cohortId} required>
          <AdminInput
            value={value.cohortId}
            onChange={(event) => onChange({ cohortId: event.target.value })}
            autoComplete="off"
            spellCheck={false}
            placeholder="123e4567-e89b-12d3-a456-426614174000"
          />
        </AdminField>
      )}
      {value.audience === 'filtered' && (
        <AudienceFilters filters={value.filters} onChange={(filters) => onChange({ filters })} />
      )}
      <AudiencePreview request={noteAudienceRequest(value)} />
    </>
  )
}
