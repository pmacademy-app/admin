'use client'

import * as React from 'react'
import {
  describeQueueing,
  executeBroadcast,
  type BroadcastTarget,
  type SeenVersions,
} from '@/components/admin/communications/BroadcastSendDialog'
import {
  BroadcastAudienceStep,
  broadcastAudience,
  BroadcastEmailStep,
  broadcastFilters,
  type BroadcastField,
  type BroadcastForm,
} from '@/components/admin/communications/BroadcastSteps'
import { SendWizard, type FormErrors, type SendChannel } from '@/components/admin/communications/SendWizard'
import { describeSendPace } from '@/components/admin/communications/send-pace'
import { apiPost } from '@/lib/api/client'
import type { ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'

const ROUTE = '/api/admin/emails/broadcasts'

function check(step: number, form: BroadcastForm): FormErrors<BroadcastField> {
  const errors: FormErrors<BroadcastField> = {}
  if (step === 0) {
    if (!form.name.trim()) errors.name = 'Give the broadcast a name.'
    if (!form.templateKey) errors.templateKey = 'Pick the email to send.'
  } else if (form.audienceMode === 'picked' && form.picked.length === 0) {
    errors.picked = 'Pick at least one person.'
  }
  return errors
}

const CHANNEL: SendChannel<BroadcastForm, BroadcastField, { data: ExecuteBroadcastResult }, SeenVersions> = {
  title: 'New email broadcast',
  description: 'One email to many people.',
  noun: 'email',
  route: ROUTE,
  emptyForm: { name: '', note: '', templateKey: '', audienceMode: 'filtered', filters: {}, picked: [] },
  check,
  draftOf: (form) => ({
    name: form.name.trim(),
    description: form.note.trim(),
    template_key: form.templateKey,
    recipient_filters: broadcastFilters(form),
  }),
  create: async (body) => {
    const result = await apiPost<{ data: { id: string } }>(ROUTE, body)
    return result.ok ? { ...result, data: result.data.data.id } : result
  },
  audienceOf: broadcastAudience,
  laterHint: 'For up to 300 people. The list of people is fixed when you schedule it.',
  timeHint: 'The learner site queues the emails within 5 minutes of this time.',
  sendConsequence: describeQueueing,
  scheduleConsequence: (count) =>
    `The list of people is fixed now. The learner site queues the emails at that time, and you can cancel it until then. ${describeSendPace(count)}`,
  // SCHEDULE_LIMIT in lib/admin/broadcast-service.ts.
  scheduleLimit: 300,
  execute: executeBroadcast,
  schedule: (id, scheduledAt, { expectedCount, expectedTemplateUpdatedAt }) =>
    apiPost(`${ROUTE}/${id}/schedule`, { scheduledAt, expectedCount, expectedTemplateUpdatedAt }),
}

export interface AdminCreateBroadcastModalProps {
  open: boolean
  onClose: () => void
  templates: AdminTemplateListItem[]
  onSent: (target: BroadcastTarget, result: ExecuteBroadcastResult) => void
  /** A draft was saved, or a broadcast was scheduled. */
  onSaved: (message: string) => void
  /** The template was edited in the meantime: load the templates again. */
  onContentChanged: () => void
}

/** Writes a new email broadcast. Give it a new `key` for every new broadcast. */
export function AdminCreateBroadcastModal({ templates, onSent, ...wizard }: AdminCreateBroadcastModalProps) {
  const find = (key: string) => templates.find((template) => template.key === key)
  const nameOf = (key: string) => find(key)?.name ?? key

  return (
    <SendWizard
      {...wizard}
      channel={CHANNEL}
      renderMessage={(step) => <BroadcastEmailStep {...step} templates={templates} />}
      renderPeople={(step) => <BroadcastAudienceStep {...step} templates={templates} />}
      factsOf={(form) => [
        { label: 'Channel', value: 'Email' },
        { label: 'Template', value: nameOf(form.templateKey) },
      ]}
      versionsOf={(form) => ({ expectedTemplateUpdatedAt: find(form.templateKey)?.liveUpdatedAt })}
      onSent={(id, form, { data }) =>
        onSent(
          {
            id,
            name: form.name.trim(),
            templateKey: form.templateKey,
            templateName: nameOf(form.templateKey),
            filters: broadcastFilters(form),
            fixedCount: data.recipientCount,
            alreadyQueued: data.totalQueued,
          },
          data
        )
      }
    />
  )
}
