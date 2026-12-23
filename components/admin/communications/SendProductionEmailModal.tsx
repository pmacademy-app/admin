'use client'

import * as React from 'react'
import { Send } from 'lucide-react'
import { EMAIL_COPY, isAutomationKey } from '@/components/admin/communications/automation-copy'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput, AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { AdminUserMultiSelectPicker } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import { apiPost } from '@/lib/api/client'
import { TEMPLATE_VARIABLE_CATALOG, TEMPLATE_VARIABLES } from '@/lib/admin/template-variables'

export interface TargetUser {
  id: string
  name: string | null
  email: string
}

/** Emails that make sense for one person. The rest depend on numbers only the learner site has. */
const CHOICES = [
  'auth.verify_email',
  'auth.welcome',
  'achievement.badge_earned',
  'achievement.level_up',
  'achievement.certificate',
  'achievement.portfolio_published',
  'learning.module_complete',
  'learning.weekly_recap',
].filter(isAutomationKey)

/** The server fills these in itself. */
const FILLED_BY_SERVER = ['verificationUrl']

const valuesNeeded = (templateKey: string) =>
  (TEMPLATE_VARIABLES[templateKey]?.required ?? []).filter((name) => !FILLED_BY_SERVER.includes(name))

const labelOf = (name: string) => TEMPLATE_VARIABLE_CATALOG.find((variable) => variable.name === name)?.description ?? name

interface Outcome {
  ok: boolean
  message: string
}

function SendForm({
  targetUser,
  onClose,
  onSuccess,
}: {
  targetUser?: TargetUser
  onClose: () => void
  onSuccess?: () => void
}) {
  const [picked, setPicked] = React.useState<TargetUser | null>(targetUser ?? null)
  const [templateKey, setTemplateKey] = React.useState('')
  const [values, setValues] = React.useState<Record<string, string>>({})
  const [isChecked, setIsChecked] = React.useState(false)
  const [isSending, setIsSending] = React.useState(false)
  const [outcome, setOutcome] = React.useState<Outcome | null>(null)
  const { formRef, showProblem } = useShowProblem()

  const needed = valuesNeeded(templateKey)
  const missing = (name: string) => (isChecked && !values[name]?.trim() ? 'Fill this in. The learner sees it.' : undefined)
  const isComplete = picked !== null && templateKey !== '' && needed.every((name) => values[name]?.trim())

  /** A different email or person is a new request. */
  const change = (apply: () => void) => {
    apply()
    setOutcome(null)
  }

  const send = async () => {
    setIsChecked(true)
    if (!picked || !isComplete) return showProblem()
    if (isSending) return
    setIsSending(true)
    setOutcome(null)
    const result = await apiPost<{ message: string }>('/api/admin/emails/production-send', {
      targetUserId: picked.id,
      templateKey,
      ...(needed.length > 0
        ? { customVariables: Object.fromEntries(needed.map((name) => [name, values[name].trim()])) }
        : {}),
    })
    setIsSending(false)
    setOutcome({ ok: result.ok, message: result.ok ? result.data.message : result.error.message })
    if (result.ok) onSuccess?.()
    else showProblem()
  }

  const isDone = outcome?.ok === true

  return (
    <AdminModal
      open
      onClose={onClose}
      bodyRef={formRef}
      busy={isSending}
      title="Send one email"
      description="A real email to one learner, from the learner site."
      footer={
        <>
          <AdminButton disabled={isSending} onClick={onClose}>
            {isDone ? 'Close' : 'Cancel'}
          </AdminButton>
          {!isDone && (
            <AdminButton variant="primary" icon={Send} busy={isSending} onClick={() => void send()}>
              {picked ? `Send to ${picked.name || picked.email}` : 'Send'}
            </AdminButton>
          )}
        </>
      }
    >
      {targetUser ? (
        <p className="rounded-lg border border-admin-border bg-admin-surface-raised px-3 py-2 text-sm text-admin-fg [overflow-wrap:anywhere]">
          To {targetUser.name ? `${targetUser.name}, ${targetUser.email}` : targetUser.email}
        </p>
      ) : (
        <AdminField label="To" error={isChecked && !picked ? 'Pick a learner.' : undefined} required>
          <AdminUserMultiSelectPicker
            singleSelect
            disabled={isSending || isDone}
            placeholder="Search by name or email"
            selectedUsers={picked ? [picked] : []}
            onChange={([user]) =>
              change(() => setPicked(user ? { id: user.id, name: user.name ?? null, email: user.email ?? '' } : null))
            }
          />
        </AdminField>
      )}
      <AdminField
        label="Email"
        hint={isAutomationKey(templateKey) ? `Normally goes to: ${EMAIL_COPY[templateKey].who}` : undefined}
        error={isChecked && !templateKey ? 'Pick the email to send.' : undefined}
        required
      >
        <AdminSelect
          value={templateKey}
          disabled={isSending || isDone}
          onChange={(event) => change(() => setTemplateKey(event.target.value))}
        >
          <option value="" disabled>
            Choose an email
          </option>
          {CHOICES.map((key) => (
            <option key={key} value={key}>
              {EMAIL_COPY[key].name}
            </option>
          ))}
        </AdminSelect>
      </AdminField>
      {needed.map((name) => (
        <AdminField key={name} label={labelOf(name)} error={missing(name)} required>
          <AdminInput
            value={values[name] ?? ''}
            disabled={isSending || isDone}
            onChange={(event) => change(() => setValues({ ...values, [name]: event.target.value }))}
          />
        </AdminField>
      ))}
      {outcome && <AdminAlert variant={outcome.ok ? 'success' : 'danger'} announce title={outcome.message} />}
    </AdminModal>
  )
}

export interface SendProductionEmailModalProps {
  isOpen: boolean
  onClose: () => void
  /** Without it, the learner is picked in the dialog. */
  targetUser?: TargetUser
  onSuccess?: () => void
}

/** One real email to one learner. */
export function SendProductionEmailModal({ isOpen, ...form }: SendProductionEmailModalProps) {
  return isOpen && <SendForm {...form} />
}
