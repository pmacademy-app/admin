'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { FileText, Send } from 'lucide-react'
import { AdminSendTestEmailModal, type TestTarget } from '@/components/admin/communications/AdminSendTestEmailModal'
import { EmailPreview } from '@/components/admin/communications/EmailPreview'
import { TemplateStatus } from '@/components/admin/communications/TemplateStatus'
import { useUnsavedQuestion } from '@/components/admin/communications/use-unsaved-question'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import type { AdminTemplateDetail } from '@/lib/admin/communications-service'
import { apiPatch } from '@/lib/api/client'
import {
  unknownWeeklyTokens,
  WEEKLY_EMAIL_TEXT,
  WEEKLY_TEXT_FIELDS,
  weeklyTokensFor,
  type WeeklyText,
} from '@/lib/growth/weekly-email-text'
import type { WeeklyEmailKey } from '@/lib/growth/weekly-emails'

type Field = keyof WeeklyText
type Errors = Partial<Record<Field, string>>

const FIELDS: Record<Field, { label: string; hint?: string; maxLength: number }> = {
  subject: { label: 'Subject', maxLength: 200 },
  preview: { label: 'Inbox preview', hint: 'The grey line an inbox shows after the subject.', maxLength: 200 },
  heading: { label: 'Heading', maxLength: 200 },
  body: { label: 'Text', hint: 'Follows "Hi" and their name. A new line starts a new paragraph.', maxLength: 3000 },
  button: { label: 'Button label', maxLength: 60 },
}
const PREVIEW_DELAY_MS = 600

const isSame = (a: WeeklyText, b: WeeklyText) => WEEKLY_TEXT_FIELDS.every((field) => a[field].trim() === b[field].trim())
const pickText = ({ subject, preview, heading, body, button }: WeeklyText): WeeklyText => ({
  subject,
  preview,
  heading,
  body,
  button,
})

function checkText(key: WeeklyEmailKey, text: WeeklyText): Errors {
  const errors: Errors = {}
  for (const field of WEEKLY_TEXT_FIELDS) {
    const unknown = unknownWeeklyTokens(key, { [field]: text[field] })
    if (!text[field].trim()) errors[field] = 'Write something here.'
    else if (unknown.length > 0) {
      errors[field] = `This email cannot fill in ${unknown.map((name) => `{{${name}}}`).join(', ')}. Use a value from the list.`
    }
  }
  return errors
}

/** The text as it was a moment ago, so the preview does not load at every key press. */
function useSettled(text: WeeklyText): WeeklyText {
  const [settled, setSettled] = React.useState(text)
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(text), PREVIEW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text])
  return settled
}

export interface WeeklyTextEditorProps {
  templateKey: WeeklyEmailKey
  detail: AdminTemplateDetail
  /** The text learners get now. */
  saved: WeeklyText
}

/** Changes the words of one weekly email. Its lesson, posts and links stay different for each learner. */
export function WeeklyTextEditor({ templateKey, detail, saved }: WeeklyTextEditorProps) {
  const router = useRouter()
  const { toast } = useAdminToast()
  /** What the text in the fields is based on. */
  const [base, setBase] = React.useState(saved)
  const [text, setText] = React.useState(saved)
  const [errors, setErrors] = React.useState<Errors>({})
  const [isSaving, setIsSaving] = React.useState(false)
  /** A save was refused, because someone else changed this email. */
  const [isRefused, setIsRefused] = React.useState(false)
  const [testing, setTesting] = React.useState<TestTarget | null>(null)
  const [target, setTarget] = React.useState<Field>('body')
  const { formRef, showProblem } = useShowProblem()
  const controls = React.useRef<Partial<Record<Field, HTMLInputElement | HTMLTextAreaElement | null>>>({})
  const settled = useSettled(text)

  const { automatic, ...original } = WEEKLY_EMAIL_TEXT[templateKey]
  const isEdited = !isSame(text, base)
  const { question } = useUnsavedQuestion(isEdited, {
    title: 'Leave without saving?',
    description: 'What you changed in this email will be lost.',
    confirmLabel: 'Leave',
  })

  const replaceText = (next: WeeklyText) => {
    setText(next)
    setErrors({})
  }

  /** Puts the value where the cursor was last. */
  const insert = (token: string) => {
    const control = controls.current[target]
    const current = text[target]
    const start = control?.selectionStart ?? current.length
    const added = `{{${token}}}`
    setText({ ...text, [target]: current.slice(0, start) + added + current.slice(control?.selectionEnd ?? start) })
    requestAnimationFrame(() => {
      control?.focus()
      control?.setSelectionRange(start + added.length, start + added.length)
    })
  }

  const isComplete = () => {
    const found = checkText(templateKey, text)
    setErrors(found)
    if (Object.keys(found).length === 0) return true
    showProblem()
    return false
  }

  const save = async () => {
    if (!isComplete()) return
    setIsSaving(true)
    const result = await apiPatch<{ message: string }>(`/api/admin/emails/weekly-text/${templateKey}`, {
      text,
      expected: base,
    })
    setIsSaving(false)
    setIsRefused(!result.ok && result.error.code === 'CONTENT_CHANGED')
    if (result.ok) setBase(text)
    toast(result.ok ? result.data.message : result.error.message, result.ok ? 'success' : 'error')
    // Also after a refusal: it brings the newer text, which the page then offers.
    router.refresh()
  }

  const settleRefusal = (choose: () => void) => () => {
    setBase(saved)
    setIsRefused(false)
    choose()
    controls.current.body?.focus()
  }

  return (
    <div ref={formRef} className="space-y-6">
      <AdminPageHeader
        title={detail.name}
        description={detail.trigger}
        icon={FileText}
        actions={
          <AdminButton
            icon={Send}
            onClick={() => isComplete() && setTesting({ templateKey, name: detail.name, weeklyText: text })}
          >
            Send test
          </AdminButton>
        }
      />
      {isRefused && (
        <AdminAlert
          variant="warning"
          announce
          title="Someone else changed this email"
          description="Your text is not saved. Loading the newer text replaces yours. If you keep yours, you can save it over theirs."
          action={
            <div className="flex flex-wrap gap-2">
              <AdminButton size="sm" onClick={settleRefusal(() => replaceText(saved))}>
                Load the newer text
              </AdminButton>
              <AdminButton size="sm" variant="ghost" onClick={settleRefusal(() => {})}>
                Keep my text
              </AdminButton>
            </div>
          }
        />
      )}

      <AdminSection
        title="Text"
        description="Saving changes this email for every learner who gets it from then on."
        meta={<TemplateStatus template={detail} />}
        actions={
          <>
            <AdminButton
              size="sm"
              variant="ghost"
              keepsFocus
              disabled={isSaving || isSame(text, original)}
              onClick={() => replaceText(pickText(original))}
            >
              Use the original text
            </AdminButton>
            <AdminButton
              size="sm"
              variant="ghost"
              keepsFocus
              disabled={!isEdited || isSaving}
              onClick={() => replaceText(base)}
            >
              Undo changes
            </AdminButton>
            <AdminButton
              size="sm"
              variant="primary"
              busy={isSaving}
              keepsFocus
              disabled={!isEdited || isSaving}
              onClick={() => void save()}
            >
              Save
            </AdminButton>
          </>
        }
      >
        <div className="grid gap-6 xl:grid-cols-2">
          <div className="min-w-0 space-y-4">
            {WEEKLY_TEXT_FIELDS.map((field) => {
              const { label, hint, maxLength } = FIELDS[field]
              const control = {
                value: text[field],
                maxLength,
                onFocus: () => setTarget(field),
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  setText({ ...text, [field]: event.target.value }),
                ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => {
                  controls.current[field] = element
                },
              }
              return (
                <AdminField key={field} label={label} hint={hint} error={errors[field]} required>
                  {field === 'body' ? <AdminTextarea rows={6} {...control} /> : <AdminInput {...control} />}
                </AdminField>
              )
            })}
            <div role="group" aria-label="Insert a value" className="space-y-2">
              <p className="text-xs font-semibold text-admin-fg">Insert a value</p>
              <p className="text-xs leading-relaxed text-admin-fg-muted">
                Goes where your cursor was in “{FIELDS[target].label}”. Each learner sees their own. If a learner has no such
                value, that one field uses the original text.
              </p>
              <div className="flex flex-wrap gap-2">
                {weeklyTokensFor(templateKey).map(({ token, label }) => (
                  <AdminButton key={token} size="sm" onClick={() => insert(token)}>
                    {label}
                  </AdminButton>
                ))}
              </div>
            </div>
          </div>
          <div className="min-w-0 space-y-3">
            <p className="text-xs font-semibold text-admin-fg">Preview with example values</p>
            <EmailPreview templateKey={templateKey} weeklyText={isPreviewable(settled) ? settled : undefined} />
            <p className="text-xs leading-relaxed text-admin-fg-muted">Added automatically: {automatic}</p>
          </div>
        </div>
      </AdminSection>

      <AdminSendTestEmailModal target={testing} onClose={() => setTesting(null)} />
      {question}
    </div>
  )
}

/** The server refuses an empty field. */
const isPreviewable = (text: WeeklyText) => WEEKLY_TEXT_FIELDS.every((field) => text[field].trim())
