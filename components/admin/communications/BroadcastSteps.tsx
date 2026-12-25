'use client'

import * as React from 'react'
import { AdminSendTestEmailModal, type TestTarget } from '@/components/admin/communications/AdminSendTestEmailModal'
import { AudienceFilters } from '@/components/admin/communications/AudienceFilters'
import { AudiencePreview } from '@/components/admin/communications/AudiencePreview'
import { RadioCards } from '@/components/admin/communications/Choices'
import { EmailPreview } from '@/components/admin/communications/EmailPreview'
import type { StepProps } from '@/components/admin/communications/SendWizard'
import type { AudienceRequest } from '@/components/admin/communications/use-audience'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput, AdminSelect, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminUserMultiSelectPicker, type SelectedUser } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import {
  CAMPAIGN_TEMPLATE,
  campaignContentSchema,
  REPEAT_TEXT,
  type CampaignContent,
  type Repeat,
} from '@/lib/admin/campaign'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import type { AdminUserFilters } from '@/lib/admin/types'

export interface BroadcastForm {
  name: string
  note: string
  templateKey: string
  audienceMode: 'filtered' | 'picked'
  filters: AdminUserFilters
  picked: SelectedUser[]
  content: Record<CampaignField, string>
  /** Only used when it is scheduled. */
  repeat: Repeat | 'never'
}

export type CampaignField = keyof CampaignContent

export type BroadcastField = 'name' | 'templateKey' | 'picked' | CampaignField

export const NO_CONTENT: Record<CampaignField, string> = {
  subject: '',
  heading: '',
  message: '',
  buttonLabel: '',
  buttonUrl: '',
}

export const isCampaign = (form: BroadcastForm) => form.templateKey === CAMPAIGN_TEMPLATE

/** The fields that were filled in, trimmed. */
export const contentOf = (form: BroadcastForm) =>
  Object.fromEntries(
    Object.entries(form.content).flatMap(([field, value]) => (value.trim() ? [[field, value.trim()]] : []))
  ) as CampaignContent

export const broadcastFilters = (form: BroadcastForm): AdminUserFilters =>
  form.audienceMode === 'picked' ? { userIds: form.picked.map((user) => user.id) } : form.filters

/** `null` until there is someone to count. */
export function broadcastAudience(form: BroadcastForm): AudienceRequest | null {
  if (!form.templateKey || (form.audienceMode === 'picked' && form.picked.length === 0)) return null
  return { channel: 'email', filters: broadcastFilters(form), templateKey: form.templateKey }
}

interface BroadcastStepProps extends StepProps<BroadcastForm, BroadcastField> {
  templates: AdminTemplateListItem[]
}

/** Why a template cannot be picked. Broadcasts have no values of their own for each person. */
function refusalOf(template: AdminTemplateListItem): string | null {
  if (template.isCritical) return 'only for signing in'
  if (!template.sendable) return 'cannot be sent yet'
  if (!template.canBroadcast) return 'needs personal values'
  if (template.isPaused) return 'switched off'
  return null
}

/** The preview follows the typing, a moment behind, so not every key asks the server. */
function CampaignPreview({ form }: { form: BroadcastForm }) {
  const typed = JSON.stringify(contentOf(form))
  const [settled, setSettled] = React.useState(typed)
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), 400)
    return () => clearTimeout(timer)
  }, [typed])
  const parsed = campaignContentSchema.safeParse(JSON.parse(settled))

  if (!parsed.success) {
    return (
      <p className="text-xs text-admin-fg-muted">
        The preview shows once the subject, heading and message are filled in and the button is complete.
      </p>
    )
  }
  return <EmailPreview templateKey={CAMPAIGN_TEMPLATE} content={parsed.data} />
}

function CampaignFields({ form, errors, onChange, templates }: BroadcastStepProps) {
  const [test, setTest] = React.useState<TestTarget | null>(null)
  const parsed = campaignContentSchema.safeParse(contentOf(form))
  const input = (field: CampaignField, max: number) => ({
    value: form.content[field],
    maxLength: max,
    autoComplete: 'off',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange({ content: { ...form.content, [field]: event.target.value } }),
  })

  return (
    <>
      {templates.find(({ key }) => key === CAMPAIGN_TEMPLATE)?.isPaused && (
        <AdminAlert variant="warning" title="Campaigns are switched off. Turn them on under Automations to send this." />
      )}
      <AdminField label="Subject" error={errors.subject} required>
        <AdminInput {...input('subject', 150)} />
      </AdminField>
      <AdminField label="Heading" hint="The first line inside the email." error={errors.heading} required>
        <AdminInput {...input('heading', 120)} />
      </AdminField>
      <AdminField label="Message" hint="Plain text. A blank line starts a new paragraph." error={errors.message} required>
        <AdminTextarea rows={6} {...input('message', 5000)} />
      </AdminField>
      <AdminField label="Button label" hint="Optional. Needs a link too." error={errors.buttonLabel}>
        <AdminInput {...input('buttonLabel', 40)} />
      </AdminField>
      <AdminField label="Button link" hint="Starts with https://" error={errors.buttonUrl}>
        <AdminInput type="url" inputMode="url" {...input('buttonUrl', 2000)} />
      </AdminField>
      <CampaignPreview form={form} />
      <div>
        <AdminButton
          size="sm"
          disabled={!parsed.success}
          onClick={() =>
            parsed.success && setTest({ templateKey: CAMPAIGN_TEMPLATE, name: 'Campaign', content: parsed.data })
          }
        >
          Send a test
        </AdminButton>
      </div>
      <AdminSendTestEmailModal target={test} onClose={() => setTest(null)} />
    </>
  )
}

/** Shown under the date when a broadcast is scheduled. */
export function RepeatChoice({ form, onChange }: StepProps<BroadcastForm, BroadcastField>) {
  return (
    <>
      <RadioCards
        legend="Repeat"
        value={form.repeat}
        onChange={(repeat) => onChange({ repeat })}
        options={[
          { value: 'never', label: 'Does not repeat' },
          { value: 'weekly', label: 'Every week' },
          { value: 'monthly', label: 'Every month' },
        ]}
      />
      {form.repeat !== 'never' && (
        <p className="text-xs text-admin-fg-muted" aria-live="polite">
          It goes out again {REPEAT_TEXT[form.repeat]}, and the audience is worked out again each time. Cancelling the one
          that is waiting ends the series.
        </p>
      )}
    </>
  )
}

export function BroadcastEmailStep(props: BroadcastStepProps) {
  const { form, errors, onChange, templates } = props
  // A campaign has its own choice: without its text it must not be picked here.
  const choices = templates.filter((template) => template.key !== CAMPAIGN_TEMPLATE)
  const usable = choices.filter((template) => refusalOf(template) === null)
  const refused = choices.filter((template) => refusalOf(template) !== null)

  return (
    <>
      <AdminField label="Name" hint="Only you see this. It helps you find the broadcast later." error={errors.name} required>
        <AdminInput
          value={form.name}
          onChange={(event) => onChange({ name: event.target.value })}
          maxLength={200}
          autoComplete="off"
          placeholder="January welcome back"
        />
      </AdminField>
      <RadioCards
        legend="What to send"
        className="sm:grid-cols-2"
        value={isCampaign(form) ? 'campaign' : 'template'}
        onChange={(kind) => onChange({ templateKey: kind === 'campaign' ? CAMPAIGN_TEMPLATE : '' })}
        options={[
          { value: 'template', label: 'Use a template', hint: 'An email that already has its text.' },
          { value: 'campaign', label: 'Write a campaign', hint: 'Your own subject, message and button.' },
        ]}
      />
      {isCampaign(form) ? (
        <CampaignFields {...props} />
      ) : (
      <AdminField
        label="Template"
        hint="The email goes out with the subject and text of the template. Templates marked below cannot be used for a broadcast."
        error={errors.templateKey}
        required
      >
        <AdminSelect value={form.templateKey} onChange={(event) => onChange({ templateKey: event.target.value })}>
          <option value="">Pick a template</option>
          {usable.map((template) => (
            <option key={template.key} value={template.key}>
              {template.name}
            </option>
          ))}
          {refused.length > 0 && (
            <optgroup label="Not available for broadcasts">
              {refused.map((template) => (
                <option key={template.key} value={template.key} disabled>
                  {`${template.name} (${refusalOf(template)})`}
                </option>
              ))}
            </optgroup>
          )}
        </AdminSelect>
      </AdminField>
      )}
      <AdminField label="Note" hint="Optional. Only you see this.">
        <AdminTextarea
          rows={2}
          value={form.note}
          onChange={(event) => onChange({ note: event.target.value })}
          maxLength={1000}
        />
      </AdminField>
      {form.templateKey && !isCampaign(form) && (
        <EmailPreview
          templateKey={form.templateKey}
          version={templates.find(({ key }) => key === form.templateKey)?.liveUpdatedAt}
        />
      )}
    </>
  )
}

export function BroadcastAudienceStep({ form, errors, onChange, templates }: BroadcastStepProps) {
  return (
    <>
      <RadioCards
        legend="Who should get it"
        className="sm:grid-cols-2"
        value={form.audienceMode}
        onChange={(audienceMode) => onChange({ audienceMode })}
        options={[
          { value: 'filtered', label: 'Everyone who matches', hint: 'Without filters this is every account.' },
          { value: 'picked', label: 'People you pick', hint: 'Search and choose them one by one.' },
        ]}
      />
      {form.audienceMode === 'picked' ? (
        <AdminField label="People" error={errors.picked} required>
          <AdminUserMultiSelectPicker selectedUsers={form.picked} onChange={(picked) => onChange({ picked })} />
        </AdminField>
      ) : (
        <AudienceFilters filters={form.filters} onChange={(filters) => onChange({ filters })} templates={templates} />
      )}
      <AudiencePreview request={broadcastAudience(form)} />
    </>
  )
}
