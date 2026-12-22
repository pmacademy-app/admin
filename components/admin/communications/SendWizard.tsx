'use client'

import * as React from 'react'
import { AudiencePreview } from '@/components/admin/communications/AudiencePreview'
import { RadioCards } from '@/components/admin/communications/Choices'
import { DateTimeField, readFutureTime } from '@/components/admin/communications/DateTimeField'
import {
  SendConfirmDialog,
  type SendFact,
  type SendRequest,
} from '@/components/admin/communications/SendConfirmDialog'
import { StepList } from '@/components/admin/communications/StepList'
import { useAudienceCount, type AudienceRequest } from '@/components/admin/communications/use-audience'
import { afterSaving, useSavedDraft } from '@/components/admin/communications/use-saved-draft'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import type { ApiResult } from '@/lib/api/client'
import { formatDateTime } from '@/lib/admin/format'

const STEPS = ['Message', 'People', 'When'] as const
const LAST = STEPS.length - 1

export type FormErrors<Field extends string> = Partial<Record<Field, string>>

export interface StepProps<Form, Field extends string> {
  form: Form
  errors: FormErrors<Field>
  onChange: (changes: Partial<Form>) => void
}

/** What differs between the channels. Define it outside a component. */
export interface SendChannel<Form, Field extends string, Result, Versions = unknown> {
  title: string
  description: string
  /** "email" or "note": used in titles and hints. */
  noun: string
  route: string
  emptyForm: Form
  /** Problems of step 1 (message) and step 2 (people). */
  check: (step: number, form: Form) => FormErrors<Field>
  /** What is saved. Has to be the same for the same form. */
  draftOf: (form: Form) => object
  create: (body: object) => Promise<ApiResult<string>>
  audienceOf: (form: Form) => AudienceRequest | null
  laterHint: string
  timeHint: string
  /** What happens after confirming, for this many people. */
  sendConsequence: (count: number) => string
  scheduleConsequence: (count: number) => string
  /** The most people a scheduled one can go to. The server enforces it. */
  scheduleLimit: number
  execute: (id: string, request: SendRequest & Versions) => Promise<ApiResult<Result>>
  schedule: (id: string, scheduledAt: string, request: SendRequest & Versions) => Promise<ApiResult<unknown>>
}

export interface SendWizardProps<Form, Field extends string, Result, Versions> {
  channel: SendChannel<Form, Field, Result, Versions>
  open: boolean
  onClose: () => void
  renderMessage: (props: StepProps<Form, Field>) => React.ReactNode
  renderPeople: (props: StepProps<Form, Field>) => React.ReactNode
  /** The lines of the confirm dialog above "When" and "People". */
  factsOf: (form: Form) => SendFact[]
  /** What was on screen. The server refuses when it was edited since. */
  versionsOf: (form: Form) => Versions
  /** Loads what is on screen again, because it was edited. */
  onContentChanged: () => void
  onSent: (id: string, form: Form, result: Result) => void
  /** A draft was saved, or the message was scheduled. */
  onSaved: (message: string) => void
}

type Timing = 'now' | 'later' | 'draft'
type Finished<Result> = { id: string; result: Result } | { scheduledAt: string }

/**
 * Writes one message to many people in three steps: message, people, when. It is always saved as
 * a draft first, so a send that fails loses nothing. Give it a new `key` for every new message.
 */
export function SendWizard<Form, Field extends string, Result, Versions>({
  channel,
  open,
  onClose,
  renderMessage,
  renderPeople,
  factsOf,
  versionsOf,
  onContentChanged,
  onSent,
  onSaved,
}: SendWizardProps<Form, Field, Result, Versions>) {
  const { noun } = channel
  const savedText = `Saved as a draft. Nobody got the ${noun} yet.`

  const [form, setForm] = React.useState(channel.emptyForm)
  const [when, setWhen] = React.useState<Timing>('now')
  const [time, setTime] = React.useState('')
  const [timeError, setTimeError] = React.useState<string | null>(null)
  const [step, setStep] = React.useState(0)
  const [errors, setErrors] = React.useState<FormErrors<Field>>({})
  const [failure, setFailure] = React.useState<string | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const [isConfirming, setIsConfirming] = React.useState(false)
  const { isSaved, save } = useSavedDraft(channel.route, channel.create)

  const audience = useAudienceCount(open && isConfirming ? channel.audienceOf(form) : null)
  const isLater = when === 'later'

  const close = () => {
    if (isSaved) onSaved(savedText)
    onClose()
  }

  const saveDraft = async () => {
    setIsSaving(true)
    setFailure(null)
    const result = await save(channel.draftOf(form))
    setIsSaving(false)
    if (!result.ok) {
      setFailure(result.error.message)
      return
    }
    onSaved(savedText)
    onClose()
  }

  const goOn = () => {
    if (step < LAST) {
      const found = channel.check(step, form)
      setErrors(found)
      if (Object.keys(found).length === 0) setStep(step + 1)
      return
    }
    if (when === 'draft') {
      void saveDraft()
      return
    }
    const { error } = isLater ? readFutureTime(time) : { error: null }
    setTimeError(error)
    if (!error) setIsConfirming(true)
  }

  const refusalOf = (count: number) =>
    isLater && count > channel.scheduleLimit
      ? `A scheduled ${noun} can go to at most ${channel.scheduleLimit} people. Send it now instead, or choose fewer people.`
      : null

  const confirm = async (confirmed: SendRequest): Promise<ApiResult<Finished<Result>>> => {
    const draft = await save(channel.draftOf(form))
    if (!draft.ok) return draft
    const id = draft.data
    const request = { ...confirmed, ...versionsOf(form) }

    if (isLater) {
      // A time that passed while the dialog was open is refused by the server.
      const scheduledAt = readFutureTime(time).iso ?? new Date(time).toISOString()
      const result = await channel.schedule(id, scheduledAt, request)
      return result.ok ? { ...result, data: { scheduledAt } } : afterSaving(result)
    }
    const result = await channel.execute(id, request)
    return result.ok ? { ...result, data: { id, result: result.data } } : afterSaving(result)
  }

  const finish = (finished: Finished<Result>) => {
    if ('scheduledAt' in finished) onSaved(`Scheduled for ${formatDateTime(finished.scheduledAt)}, India time.`)
    else onSent(finished.id, form, finished.result)
    onClose()
  }

  const stepProps: StepProps<Form, Field> = {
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
        open={open}
        onClose={close}
        busy={isSaving}
        size="lg"
        title={channel.title}
        description={channel.description}
        footer={
          <>
            <AdminButton disabled={isSaving} onClick={() => (step === 0 ? close() : setStep(step - 1))}>
              {step === 0 ? 'Cancel' : 'Back'}
            </AdminButton>
            <AdminButton variant="primary" busy={isSaving} onClick={goOn}>
              {step < LAST ? 'Next' : { now: 'Send…', later: 'Schedule…', draft: 'Save draft' }[when]}
            </AdminButton>
          </>
        }
      >
        <StepList steps={STEPS} current={step} />
        {failure && <AdminAlert variant="danger" announce title={failure} />}
        {isSaved && (
          <AdminAlert variant="info" title={savedText} description="Send it from here, or later from the list." />
        )}
        {step === 0 && renderMessage(stepProps)}
        {step === 1 && renderPeople(stepProps)}
        {step === LAST && (
          <>
            <AudiencePreview
              request={channel.audienceOf(form)}
              warningFor={(count) => {
                const refusal = refusalOf(count)
                return (
                  refusal && (
                    <AdminAlert
                      variant="warning"
                      announce
                      className="mt-3"
                      title={refusal}
                      action={
                        <AdminButton size="sm" onClick={() => setWhen('now')}>
                          Send now instead
                        </AdminButton>
                      }
                    />
                  )
                )
              }}
            />
            <RadioCards
              legend="When"
              value={when}
              onChange={setWhen}
              options={[
                { value: 'now', label: 'Now', hint: 'You confirm the number of people first.' },
                { value: 'later', label: 'At a set time', hint: channel.laterHint },
                { value: 'draft', label: 'Not yet', hint: `Saves a draft. Nobody gets the ${noun}.` },
              ]}
            />
            {isLater && (
              <DateTimeField
                label="Date and time"
                value={time}
                onValueChange={(value) => {
                  setTime(value)
                  setTimeError(null)
                }}
                hint={channel.timeHint}
                error={timeError}
                required
              />
            )}
          </>
        )}
      </AdminModal>

      <SendConfirmDialog
        open={open && isConfirming}
        onOpenChange={setIsConfirming}
        title={`${isLater ? 'Schedule' : 'Send'} this ${noun}?`}
        facts={[
          ...factsOf(form),
          { label: 'When', value: isLater ? `${formatDateTime(time)}, India time` : 'Now' },
        ]}
        count={audience.count}
        countFailed={audience.isFailed}
        onRetryCount={audience.retry}
        consequence={isLater ? channel.scheduleConsequence : channel.sendConsequence}
        refusal={refusalOf}
        confirmLabel={(who) => (isLater ? `Schedule for ${who}` : `Send to ${who} now`)}
        onConfirm={confirm}
        onDone={finish}
        onContentChanged={(message) => {
          setFailure(message)
          setStep(0)
          onContentChanged()
        }}
      />
    </>
  )
}
