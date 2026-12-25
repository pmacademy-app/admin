'use client'

import * as React from 'react'
import {
  BROADCAST_ROUTE,
  describeQueueing,
  executeBroadcast,
  readBroadcast,
  type BroadcastTarget,
  type SeenVersions,
} from '@/components/admin/communications/BroadcastSendDialog'
import {
  BroadcastAudienceStep,
  broadcastAudience,
  BroadcastEmailStep,
  broadcastFilters,
  contentOf,
  isCampaign,
  NO_CONTENT,
  RepeatChoice,
  type BroadcastField,
  type BroadcastForm,
} from '@/components/admin/communications/BroadcastSteps'
import { SendWizard, type FormErrors, type SendChannel } from '@/components/admin/communications/SendWizard'
import { describeSendPace } from '@/components/admin/communications/send-pace'
import { campaignContentSchema, REPEAT_TEXT } from '@/lib/admin/campaign'
import { apiPatch, apiPost } from '@/lib/api/client'
import type { BroadcastRecord, ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'

function check(step: number, form: BroadcastForm): FormErrors<BroadcastField> {
  const errors: FormErrors<BroadcastField> = {}
  if (step === 0) {
    if (!form.name.trim()) errors.name = 'Give the broadcast a name.'
    if (!form.templateKey) errors.templateKey = 'Pick the email to send.'
    if (isCampaign(form)) {
      for (const issue of campaignContentSchema.safeParse(contentOf(form)).error?.issues ?? []) {
        errors[issue.path[0] as BroadcastField] ??= issue.message
      }
    }
  } else if (form.audienceMode === 'picked' && form.picked.length === 0) {
    errors.picked = 'Pick at least one person.'
  }
  return errors
}

type Answer = { data: ExecuteBroadcastResult }

const CHANNEL: SendChannel<BroadcastForm, BroadcastField, Answer, BroadcastRecord, SeenVersions> = {
  title: 'New email broadcast',
  description: 'One email to many people.',
  noun: 'email',
  emptyForm: {
    name: '',
    note: '',
    templateKey: '',
    audienceMode: 'filtered',
    filters: {},
    picked: [],
    content: NO_CONTENT,
    repeat: 'never',
  },
  check,
  draftOf: (form) => ({
    name: form.name.trim(),
    description: form.note.trim(),
    template_key: form.templateKey,
    recipient_filters: broadcastFilters(form),
    ...(isCampaign(form) && { content: contentOf(form) }),
  }),
  // Always makes a new broadcast, so it cannot come back with someone else's text.
  create: async (body) => {
    const result = await apiPost<{ data: BroadcastRecord }>(BROADCAST_ROUTE, body)
    if (!result.ok) return result
    const { id, updated_at } = result.data.data
    return { ...result, data: { id, updatedAt: updated_at } }
  },
  update: async (id, body) => {
    const result = await apiPatch(`${BROADCAST_ROUTE}/${id}`, body)
    return result.ok ? { ...result, data: { id } } : result
  },
  read: readBroadcast,
  scheduledAtOf: ({ scheduled_at }) => scheduled_at,
  audienceOf: broadcastAudience,
  laterHint: 'The list of people is fixed when you schedule it.',
  timeHint: 'The learner site queues the emails within 5 minutes of this time.',
  sendConsequence: describeQueueing,
  scheduleConsequence: (count) =>
    `The list of people is fixed now. The learner site queues the emails at that time, and you can cancel it until then. ${describeSendPace(count)}`,
  execute: executeBroadcast,
  schedule: (id, scheduledAt, request, { repeat }) =>
    apiPost(`${BROADCAST_ROUTE}/${id}/schedule`, {
      scheduledAt,
      ...request,
      ...(repeat !== 'never' && { repeat }),
    }),
}

/** A new draft with the text and filters of an earlier broadcast. Never its list of people. */
export function formFrom(broadcast: BroadcastRecord): BroadcastForm {
  const { userIds, ...filters } = broadcast.recipient_filters
  return {
    name: broadcast.name,
    note: broadcast.description ?? '',
    templateKey: broadcast.template_key,
    // Picked people have to be picked again: without them the filters would mean everyone.
    audienceMode: userIds ? 'picked' : 'filtered',
    filters,
    picked: [],
    content: { ...NO_CONTENT, ...broadcast.content },
    repeat: 'never',
  }
}

export interface AdminCreateBroadcastModalProps {
  open: boolean
  onClose: () => void
  templates: AdminTemplateListItem[]
  /** What the form starts with, to use an earlier broadcast again. */
  initial?: BroadcastForm
  onSent: (target: BroadcastTarget, result: ExecuteBroadcastResult) => void
  /** It is on its way or over, although the answer did not say so. */
  onMoved: (broadcast: BroadcastRecord) => void
  /** Closed without knowing whether it went out. */
  onUnsure: (message: string) => void
  /** A draft was saved, or a broadcast was scheduled. */
  onSaved: (message: string) => void
  /** The template was edited in the meantime: load the templates again. */
  onContentChanged: () => void
}

/** Writes a new email broadcast. Give it a new `key` for every new broadcast. */
export function AdminCreateBroadcastModal({ templates, initial, onSent, ...wizard }: AdminCreateBroadcastModalProps) {
  const find = (key: string) => templates.find((template) => template.key === key)
  const nameOf = (key: string) => find(key)?.name ?? key

  return (
    <SendWizard
      {...wizard}
      channel={initial ? { ...CHANNEL, emptyForm: initial } : CHANNEL}
      renderMessage={(step) => <BroadcastEmailStep {...step} templates={templates} />}
      renderPeople={(step) => <BroadcastAudienceStep {...step} templates={templates} />}
      renderSchedule={(step) => <RepeatChoice {...step} />}
      factsOf={(form, isLater) => [
        { label: 'Channel', value: 'Email' },
        { label: 'Template', value: nameOf(form.templateKey) },
        ...(isCampaign(form) ? [{ label: 'Subject', value: form.content.subject.trim() }] : []),
        ...(isLater && form.repeat !== 'never' ? [{ label: 'Repeats', value: REPEAT_TEXT[form.repeat].replace('every', 'Every') }] : []),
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
            ...(isCampaign(form) && { content: contentOf(form) }),
            fixedCount: data.recipientCount,
            alreadyQueued: data.totalQueued,
          },
          data
        )
      }
    />
  )
}
