'use client'

import * as React from 'react'
import { AudienceFilters } from '@/components/admin/communications/AudienceFilters'
import { AudiencePreview } from '@/components/admin/communications/AudiencePreview'
import { RadioCards } from '@/components/admin/communications/Choices'
import { EmailPreview } from '@/components/admin/communications/EmailPreview'
import type { StepProps } from '@/components/admin/communications/SendWizard'
import type { AudienceRequest } from '@/components/admin/communications/use-audience'
import { AdminInput, AdminSelect, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminUserMultiSelectPicker, type SelectedUser } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import type { AdminUserFilters } from '@/lib/admin/types'

export interface BroadcastForm {
  name: string
  note: string
  templateKey: string
  audienceMode: 'filtered' | 'picked'
  filters: AdminUserFilters
  picked: SelectedUser[]
}

export type BroadcastField = 'name' | 'templateKey' | 'picked'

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

export function BroadcastEmailStep({ form, errors, onChange, templates }: BroadcastStepProps) {
  const usable = templates.filter((template) => refusalOf(template) === null)
  const refused = templates.filter((template) => refusalOf(template) !== null)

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
      <AdminField label="Note" hint="Optional. Only you see this.">
        <AdminTextarea
          rows={2}
          value={form.note}
          onChange={(event) => onChange({ note: event.target.value })}
          maxLength={1000}
        />
      </AdminField>
      {form.templateKey && (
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
