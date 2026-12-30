'use client'

import * as React from 'react'
import { Send } from 'lucide-react'
import type { TemplateText } from '@/components/admin/communications/TemplateFields'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import type { CampaignContent } from '@/lib/admin/campaign'
import { apiPost } from '@/lib/api/client'
import type { WeeklyText } from '@/lib/growth/weekly-email-text'

const looksLikeEmail = (value: string) => /^\S+@\S+\.\S+$/.test(value)

export interface TestTarget {
  templateKey: string
  name: string
  /** Text that is not saved yet. Without it the saved template is used. */
  draft?: TemplateText
  /** The text of a campaign. */
  content?: CampaignContent
  /** The words of a weekly email, saved or not. */
  weeklyText?: WeeklyText
}

/** Sends one test email with example values, straight to the address typed in. */
export function AdminSendTestEmailModal({ target, onClose }: { target: TestTarget | null; onClose: () => void }) {
  const [address, setAddress] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [outcome, setOutcome] = React.useState<{ ok: boolean; message: string } | null>(null)
  const [isSending, setIsSending] = React.useState(false)
  const { formRef, showProblem } = useShowProblem()

  const close = () => {
    setError(null)
    setOutcome(null)
    onClose()
  }

  const send = async () => {
    if (!target || isSending) return
    if (!looksLikeEmail(address.trim())) {
      setError('Enter a full email address.')
      showProblem()
      return
    }
    setError(null)
    setOutcome(null)
    setIsSending(true)
    const result = await apiPost<{ message: string }>('/api/admin/emails/test-send', {
      templateKey: target.templateKey,
      toEmail: address.trim(),
      ...(target.content ? { content: target.content } : {}),
      ...(target.weeklyText ? { weeklyText: target.weeklyText } : {}),
      ...(target.draft ? { subjectLine: target.draft.subject, bodyHtml: target.draft.html } : {}),
    })
    setIsSending(false)
    setOutcome({ ok: result.ok, message: result.ok ? result.data.message : result.error.message })
  }

  return (
    <AdminModal
      open={target !== null}
      onClose={close}
      bodyRef={formRef}
      busy={isSending}
      title={target ? `Test “${target.name}”` : ''}
      description={
        target?.content
          ? 'Sends your campaign text to this address. Learners get nothing.'
          : target?.draft || target?.weeklyText
          ? 'Sends the text on this page, saved or not, with example values. Learners get nothing.'
          : 'Sends the saved email with example values. Learners get nothing.'
      }
      footer={
        <>
          <AdminButton disabled={isSending} onClick={close}>
            Close
          </AdminButton>
          <AdminButton variant="primary" icon={Send} busy={isSending} onClick={() => void send()}>
            Send test
          </AdminButton>
        </>
      }
    >
      <AdminField label="Send to" hint="The subject starts with [Test]." error={error} required>
        <AdminInput
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && void send()}
        />
      </AdminField>
      {outcome && <AdminAlert variant={outcome.ok ? 'success' : 'danger'} announce title={outcome.message} />}
    </AdminModal>
  )
}
