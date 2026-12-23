'use client'

import * as React from 'react'
import {
  checkTemplateText,
  TemplateFields,
  type TemplateText,
  type TemplateTextErrors,
} from '@/components/admin/communications/TemplateFields'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import { apiPost } from '@/lib/api/client'

const KEY_PATTERN = /^[a-z0-9_.-]+$/i

function checkKey(key: string): string | undefined {
  if (!key) return 'Add a key.'
  return KEY_PATTERN.test(key) ? undefined : 'Use only letters, numbers, dots, hyphens and underscores.'
}

export interface AdminCreateTemplateModalProps {
  open: boolean
  onClose: () => void
  /** Gets the server's message. */
  onCreated: (message: string) => void
}

/** A new email template from pasted HTML. Mount it with a new `key` for every template. */
export function AdminCreateTemplateModal({ open, onClose, onCreated }: AdminCreateTemplateModalProps) {
  const [key, setKey] = React.useState('')
  const [text, setText] = React.useState<TemplateText>({ subject: '', html: '' })
  const [errors, setErrors] = React.useState<TemplateTextErrors & { key?: string }>({})
  const [failure, setFailure] = React.useState<string | null>(null)
  const [isSaving, setIsSaving] = React.useState(false)
  const { formRef, showProblem } = useShowProblem()

  const save = async () => {
    const keyError = checkKey(key.trim())
    const found = { ...checkTemplateText(text), ...(keyError ? { key: keyError } : {}) }
    setErrors(found)
    if (Object.keys(found).length > 0) return showProblem()
    if (isSaving) return

    setIsSaving(true)
    setFailure(null)
    const result = await apiPost<{ message: string }>('/api/admin/notifications/templates', {
      key: key.trim(),
      subjectLine: text.subject.trim(),
      bodyHtml: text.html.trim(),
    })
    setIsSaving(false)
    if (!result.ok) {
      setFailure(result.error.message)
      showProblem()
      return
    }
    onCreated(result.data.message)
    onClose()
  }

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      bodyRef={formRef}
      busy={isSaving}
      size="lg"
      title="New email template"
      footer={
        <>
          <AdminButton disabled={isSaving} onClick={onClose}>
            Cancel
          </AdminButton>
          <AdminButton variant="primary" busy={isSaving} onClick={() => void save()}>
            Save template
          </AdminButton>
        </>
      }
    >
      <AdminAlert
        variant="warning"
        title="A new template cannot be sent yet"
        description="The learner site only sends the templates built into it. You can write and test a new one here. To change an email learners already get, open that template in the list."
      />
      {failure && <AdminAlert variant="danger" announce title={failure} />}
      <AdminField
        label="Key"
        hint="Small letters with a dot, for example cohort.launch. The part after the dot becomes the name."
        error={errors.key}
        required
      >
        <AdminInput
          value={key}
          maxLength={120}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => setKey(event.target.value)}
        />
      </AdminField>
      <TemplateFields text={text} onChange={setText} errors={errors} />
    </AdminModal>
  )
}
