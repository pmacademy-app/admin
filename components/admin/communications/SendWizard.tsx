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
import {
  attemptSend,
  lookUp,
  type SavedMessage,
  type SendAttempt,
} from '@/components/admin/communications/send-attempt'
import { describeLeftUnsure, type MessageNoun } from '@/components/admin/communications/send-problem'
import { StepList } from '@/components/admin/communications/StepList'
import { useAudienceCount, type AudienceRequest } from '@/components/admin/communications/use-audience'
import { useCloseGuard } from '@/components/admin/communications/use-close-guard'
import { useSavedDraft, type DraftRoutes, type SavedDraft } from '@/components/admin/communications/use-saved-draft'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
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

/** The confirmed number, and what the server has to refuse when it was edited since. */
type ConfirmedRequest<Versions> = SendRequest & { expectedUpdatedAt?: string } & Versions

/** What differs between the channels. Define it outside a component. */
export interface SendChannel<Form, Field extends string, Result, Item extends SavedMessage, Versions = unknown>
  extends DraftRoutes<object> {
  title: string
  description: string
  noun: MessageNoun
  emptyForm: Form
  /** Problems of step 1 (message) and step 2 (people). */
  check: (step: number, form: Form) => FormErrors<Field>
  /** What is saved. Has to be the same for the same form. */
  draftOf: (form: Form) => object
  /** Reads the saved message again. */
  read: (id: string) => Promise<ApiResult<Item>>
  scheduledAtOf: (item: Item) => string | null
  audienceOf: (form: Form) => AudienceRequest | null
  laterHint: string
  timeHint: string
  /** What happens after confirming, for this many people. */
  sendConsequence: (count: number) => string
  scheduleConsequence: (count: number) => string
  /** The most people a scheduled one can go to. The server enforces it. */
  scheduleLimit: number
  execute: (id: string, request: ConfirmedRequest<Versions>) => Promise<ApiResult<Result>>
  schedule: (id: string, scheduledAt: string, request: ConfirmedRequest<Versions>) => Promise<ApiResult<unknown>>
}

export interface SendWizardProps<Form, Field extends string, Result, Item extends SavedMessage, Versions> {
  channel: SendChannel<Form, Field, Result, Item, Versions>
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
  /** It is on its way or over, although the answer did not say so. */
  onMoved: (item: Item) => void
  /** Closed without knowing whether it went out. */
  onUnsure: (message: string) => void
  /** A draft was saved, or the message was scheduled. */
  onSaved: (message: string) => void
}

type Timing = 'now' | 'later' | 'draft'
type Finished<Result> = { id: string; result: Result } | { scheduledAt: string }

const scheduledText = (at: string) => `Scheduled for ${formatDateTime(at)}, India time.`

const isDraft = ({ status }: SavedMessage) => status === 'draft'

/**
 * Writes one message to many people in three steps: message, people, when. It is always saved as
 * a draft first, so a send that fails loses nothing. Give it a new `key` for every new message.
 */
export function SendWizard<Form, Field extends string, Result, Item extends SavedMessage, Versions>({
  channel,
  open,
  onClose,
  renderMessage,
  renderPeople,
  factsOf,
  versionsOf,
  onContentChanged,
  onSent,
  onMoved,
  onUnsure,
  onSaved,
}: SendWizardProps<Form, Field, Result, Item, Versions>) {
  const { noun } = channel

  const [form, setForm] = React.useState(channel.emptyForm)
  const [when, setWhen] = React.useState<Timing>('now')
  const [time, setTime] = React.useState('')
  const [timeError, setTimeError] = React.useState<string | null>(null)
  const [step, setStep] = React.useState(0)
  const [errors, setErrors] = React.useState<FormErrors<Field>>({})
  const [failure, setFailure] = React.useState<string | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const [isConfirming, setIsConfirming] = React.useState(false)
  /**
   * False from the moment a send or a schedule starts, and true again only when the server refused
   * it. When the answer got lost it can still start late, so then it stays false.
   */
  const [nobodyGotIt, setNobodyGotIt] = React.useState(true)
  const { formRef, showProblem } = useShowProblem()
  const { draft, isUnsaved, save, saveAgain } = useSavedDraft(channel, channel.draftOf(channel.emptyForm))

  const audience = useAudienceCount(open && isConfirming ? channel.audienceOf(form) : null)
  const isLater = when === 'later'
  const savedText = nobodyGotIt ? `Saved as a draft. Nobody got the ${noun} yet.` : 'Saved as a draft.'

  const { close, question } = useCloseGuard(
    open && isUnsaved(channel.draftOf(form)),
    () => {
      if (draft) onSaved(savedText)
      onClose()
    },
    draft ? 'The draft stays the way it was last saved. What you changed since then will be lost.' : undefined
  )

  /**
   * Saves the form. A draft from an earlier try may have gone out since, late or from the list.
   * Then it must not be changed or sent again.
   */
  const saveUnlessMoved = async (): Promise<
    Extract<SendAttempt<SavedDraft, Item>, { kind: 'done' }> | SendAttempt<never, Item>
  > => {
    if (draft) {
      const found = await lookUp({ read: () => channel.read(draft.id), isWaiting: isDraft })
      if (found.kind === 'unsure' && nobodyGotIt) return { kind: 'refused', error: found.error }
      if (found.kind !== 'waiting') return found
    }
    const result = await save(channel.draftOf(form))
    return result.ok ? { kind: 'done', data: result.data } : { kind: 'refused', error: result.error }
  }

  const showMoved = (item: Item) => {
    const scheduledAt = channel.scheduledAtOf(item)
    if (item.status === 'scheduled' && scheduledAt) onSaved(scheduledText(scheduledAt))
    else onMoved(item)
    onClose()
  }

  const saveDraft = async () => {
    setIsSaving(true)
    setFailure(null)
    const attempt = await saveUnlessMoved()
    setIsSaving(false)
    if (attempt.kind === 'done') {
      onSaved(savedText)
      onClose()
    } else if (attempt.kind === 'moved') {
      showMoved(attempt.item)
    } else {
      setFailure(attempt.kind === 'refused' ? attempt.error.message : describeLeftUnsure(noun, 'send'))
      showProblem()
    }
  }

  const goOn = () => {
    if (step < LAST) {
      const found = channel.check(step, form)
      setErrors(found)
      if (Object.keys(found).length === 0) setStep(step + 1)
      else showProblem()
      return
    }
    if (when === 'draft') {
      void saveDraft()
      return
    }
    const { error } = isLater ? readFutureTime(time) : { error: null }
    setTimeError(error)
    if (error) showProblem()
    else setIsConfirming(true)
  }

  const refusalOf = (count: number) =>
    isLater && count > channel.scheduleLimit
      ? `A scheduled ${noun} can go to at most ${channel.scheduleLimit} people. Send it now instead, or choose fewer people.`
      : null

  const confirm = async (confirmed: SendRequest): Promise<SendAttempt<Finished<Result>, Item>> => {
    const saved = await saveUnlessMoved()
    if (saved.kind !== 'done') return saved
    const { id, updatedAt } = saved.data
    const request = { ...confirmed, ...versionsOf(form), expectedUpdatedAt: updatedAt }

    const send = async (): Promise<ApiResult<Finished<Result>>> => {
      if (!isLater) {
        const result = await channel.execute(id, request)
        return result.ok ? { ...result, data: { id, result: result.data } } : result
      }
      // A time that passed while the dialog was open is refused by the server.
      const scheduledAt = readFutureTime(time).iso ?? new Date(time).toISOString()
      const result = await channel.schedule(id, scheduledAt, request)
      return result.ok ? { ...result, data: { scheduledAt } } : result
    }
    setNobodyGotIt(false)
    const attempt = await attemptSend(send, { read: () => channel.read(id), isWaiting: isDraft })
    if (attempt.kind !== 'refused') return attempt
    setNobodyGotIt(nobodyGotIt)
    return { kind: 'refused', error: { ...attempt.error, message: `Saved as a draft. ${attempt.error.message}` } }
  }

  const finish = (finished: Finished<Result>) => {
    if ('scheduledAt' in finished) onSaved(scheduledText(finished.scheduledAt))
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
        bodyRef={formRef}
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
        {draft && nobodyGotIt && (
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
        noun={noun}
        action={isLater ? 'schedule' : 'send'}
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
        onMoved={showMoved}
        onUnsure={(message) => {
          onUnsure(message)
          onClose()
        }}
        onContentChanged={(message) => {
          setFailure(message)
          showProblem()
          setStep(0)
          saveAgain()
          onContentChanged()
        }}
      />
      {question}
    </>
  )
}
