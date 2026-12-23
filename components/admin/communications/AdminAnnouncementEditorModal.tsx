'use client'

import * as React from 'react'
import {
  announcementBody,
  checkAnnouncement,
  toAnnouncementForm,
  type AnnouncementErrors,
  type AnnouncementForm,
} from '@/components/admin/communications/announcement-form'
import { ANNOUNCEMENT_TYPES } from '@/components/admin/communications/announcement-state'
import { RadioCards } from '@/components/admin/communications/Choices'
import { DateTimeField } from '@/components/admin/communications/DateTimeField'
import { useCloseGuard } from '@/components/admin/communications/use-close-guard'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput, AdminSelect, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { AdminToggle } from '@/components/admin/ui/AdminToggle'
import { AdminUserMultiSelectPicker } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import { ADMIN_TONES } from '@/components/admin/ui/tones'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import { apiPatch, apiPost } from '@/lib/api/client'
import type { AnnouncementType, SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import { cn } from '@/lib/utils'

const ROUTE = '/api/admin/announcements'

const SAVE_LABEL = { now: 'Publish now', later: 'Save plan', draft: 'Save draft', keep: 'Save changes' }
const SAVED_TEXT = {
  now: 'Published. Learners see it now.',
  later: 'Saved.',
  draft: 'Saved as a draft. Nobody sees it yet.',
  keep: 'Changes saved.',
}

interface FieldsProps {
  form: AnnouncementForm
  errors: AnnouncementErrors
  onChange: (changes: Partial<AnnouncementForm>) => void
}

function ContentFields({ form, errors, onChange }: FieldsProps) {
  return (
    <>
      <AdminField label="Title" error={errors.title} required>
        <AdminInput
          value={form.title}
          onChange={(event) => onChange({ title: event.target.value })}
          maxLength={200}
          autoComplete="off"
        />
      </AdminField>
      <AdminField label="Message" error={errors.content} required>
        <AdminTextarea
          rows={3}
          value={form.content}
          onChange={(event) => onChange({ content: event.target.value })}
          maxLength={5000}
        />
      </AdminField>
      <div className="grid gap-4 sm:grid-cols-2">
        <AdminField label="Link" hint="Optional, for example /academy." error={errors.linkUrl}>
          <AdminInput
            value={form.linkUrl}
            onChange={(event) => onChange({ linkUrl: event.target.value })}
            maxLength={500}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
          />
        </AdminField>
        <AdminField label="Link text" hint="Without it the link says Learn more.">
          <AdminInput
            value={form.linkText}
            onChange={(event) => onChange({ linkText: event.target.value })}
            maxLength={80}
            autoComplete="off"
          />
        </AdminField>
        <AdminField label="Kind" hint="Sets the colour of the banner.">
          <AdminSelect value={form.type} onChange={(event) => onChange({ type: event.target.value as AnnouncementType })}>
            {Object.entries(ANNOUNCEMENT_TYPES).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </AdminSelect>
        </AdminField>
        <AdminField label="Order" hint="1 to 100. The highest shows first." error={errors.priority}>
          <AdminInput
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={form.priority}
            onChange={(event) => onChange({ priority: event.target.value })}
          />
        </AdminField>
      </div>
    </>
  )
}

/** What the banner says. The learner site has its own colours for each kind. */
function BannerPreview({ form }: { form: AnnouncementForm }) {
  const tone = ADMIN_TONES[ANNOUNCEMENT_TYPES[form.type].tone]
  return (
    <section aria-label="Preview">
      <p className="mb-1.5 text-xs font-semibold text-admin-fg">Preview</p>
      <p className={cn('rounded-lg border px-4 py-3 text-sm text-admin-fg [overflow-wrap:anywhere]', tone.surface)}>
        <strong className="font-semibold">{form.title.trim() || 'Title'}</strong> {form.content.trim() || 'Message'}{' '}
        {form.linkUrl.trim() && (
          <span className="font-semibold underline underline-offset-2">{form.linkText.trim() || 'Learn more'}</span>
        )}
      </p>
    </section>
  )
}

function AudienceFields({ form, errors, onChange }: FieldsProps) {
  return (
    <>
      <RadioCards
        legend="Who sees it"
        value={form.audience}
        onChange={(audience) => onChange({ audience })}
        options={[
          { value: 'all', label: 'Everyone', hint: 'All learners.' },
          { value: 'cohort', label: 'One cohort', hint: 'You need its ID.' },
          { value: 'individual', label: 'One person', hint: 'Search and pick them.' },
        ]}
      />
      {form.audience === 'individual' && (
        <AdminField label="Person" error={errors.person} required>
          <AdminUserMultiSelectPicker
            singleSelect
            selectedUsers={form.person}
            onChange={(person) => onChange({ person })}
          />
        </AdminField>
      )}
      {form.audience === 'cohort' && (
        <AdminField label="Cohort ID" hint="Paste the ID from the database." error={errors.cohortId} required>
          <AdminInput
            value={form.cohortId}
            onChange={(event) => onChange({ cohortId: event.target.value })}
            autoComplete="off"
            spellCheck={false}
          />
        </AdminField>
      )}
    </>
  )
}

function TimingFields({ form, errors, onChange, canPlan }: FieldsProps & { canPlan: boolean }) {
  return (
    <>
      {canPlan && (
        <RadioCards
          legend="When"
          value={form.timing}
          onChange={(timing) => onChange({ timing })}
          options={[
            { value: 'draft', label: 'Not yet', hint: 'Saves a draft. Nobody sees it.' },
            { value: 'now', label: 'Now', hint: 'Learners see it as soon as you save.' },
            { value: 'later', label: 'At a set time', hint: 'You publish it by hand at that time.' },
          ]}
        />
      )}
      {form.timing === 'later' && (
        <>
          <DateTimeField
            label="Planned for"
            value={form.startsAt}
            onValueChange={(startsAt) => onChange({ startsAt })}
            error={errors.startsAt}
            required
          />
          <AdminAlert
            variant="warning"
            title="It does not go live by itself"
            description="Come back at that time and press Publish in the list. Until then nobody sees it."
          />
        </>
      )}
      <DateTimeField
        label="Ends"
        value={form.endsAt}
        onValueChange={(endsAt) => onChange({ endsAt })}
        hint="Optional. After this time learners no longer see it."
        error={errors.endsAt}
      />
    </>
  )
}

function EditorForm({
  announcement,
  onClose,
  onSaved,
}: {
  announcement: SystemAnnouncementItem | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const [original] = React.useState(() => toAnnouncementForm(announcement))
  const [form, setForm] = React.useState(original)
  const [errors, setErrors] = React.useState<AnnouncementErrors>({})
  const [failure, setFailure] = React.useState<string | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const { formRef, showProblem } = useShowProblem()
  const { close, question } = useCloseGuard(JSON.stringify(form) !== JSON.stringify(original), onClose)

  const save = async () => {
    const found = checkAnnouncement(form, original)
    setErrors(found)
    if (Object.keys(found).length > 0) return showProblem()
    if (isSaving) return

    setIsSaving(true)
    setFailure(null)
    const body = announcementBody(form, original)
    const result = announcement
      ? await apiPatch<{ notice?: string }>(`${ROUTE}/${announcement.id}`, body)
      : await apiPost<{ notice?: string }>(ROUTE, body)
    setIsSaving(false)
    if (!result.ok) {
      setFailure(result.error.message)
      showProblem()
      return
    }
    onSaved([SAVED_TEXT[form.timing], result.data.notice].filter(Boolean).join(' '))
    onClose()
  }

  const fields: FieldsProps = {
    form,
    errors,
    onChange: (changes) => {
      setForm((current) => ({ ...current, ...changes }))
      setErrors({})
    },
  }

  return (
    <>
      <AdminModal
        open
        onClose={close}
        bodyRef={formRef}
        busy={isSaving}
        size="lg"
        title={announcement ? 'Edit announcement' : 'New announcement'}
        description="A banner at the top of the learner site. No email is sent."
        footer={
          <>
            <AdminButton disabled={isSaving} onClick={close}>
              Cancel
            </AdminButton>
            <AdminButton variant="primary" busy={isSaving} onClick={() => void save()}>
              {SAVE_LABEL[form.timing]}
            </AdminButton>
          </>
        }
      >
        {announcement?.status === 'active' && (
          <AdminAlert
            variant="info"
            title="This announcement is published"
            description="Learners see your changes as soon as you save."
          />
        )}
        {failure && <AdminAlert variant="danger" announce title={failure} />}
        <ContentFields {...fields} />
        <BannerPreview form={form} />
        <AudienceFields {...fields} />
        <TimingFields {...fields} canPlan={original.timing !== 'keep'} />
        <AdminField label="Learners can close it" hint="Off means it stays until it ends or you hide it.">
          <AdminToggle pressed={form.dismissible} onPressedChange={(dismissible) => fields.onChange({ dismissible })} />
        </AdminField>
      </AdminModal>
      {question}
    </>
  )
}

export interface AdminAnnouncementEditorModalProps {
  open: boolean
  /** The announcement to edit. `null` writes a new one. */
  announcement: SystemAnnouncementItem | null
  onClose: () => void
  onSaved: (message: string) => void
}

/** Writes or changes an announcement. Every announcement it opens with gets a form of its own. */
export function AdminAnnouncementEditorModal({ open, announcement, ...form }: AdminAnnouncementEditorModalProps) {
  return open && <EditorForm key={announcement?.id ?? 'new'} announcement={announcement} {...form} />
}
