'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { FileText, Pause, Play, Send } from 'lucide-react'
import { AdminSendTestEmailModal, type TestTarget } from '@/components/admin/communications/AdminSendTestEmailModal'
import {
  checkTemplateText,
  TemplateFields,
  unknownNames,
  type TemplateText,
  type TemplateTextErrors,
} from '@/components/admin/communications/TemplateFields'
import { TemplatePauseDialog, type PauseTarget } from '@/components/admin/communications/TemplatePauseDialog'
import { TemplateStatus } from '@/components/admin/communications/TemplateStatus'
import { useUnsavedQuestion } from '@/components/admin/communications/use-unsaved-question'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { useShowProblem } from '@/components/admin/ui/use-show-problem'
import { CAMPAIGN_TEMPLATE } from '@/lib/admin/campaign'
import { apiPatch, type ApiResult } from '@/lib/api/client'
import type { AdminTemplateDetail } from '@/lib/admin/communications-service'

type SaveStatus = 'draft' | 'published'

/** A stored text and which one it is. */
interface StoredText extends TemplateText {
  /** 0 is the built-in text. */
  version: number
  isDraft: boolean
}

const storedText = (detail: AdminTemplateDetail): StoredText => ({
  subject: detail.subjectLine,
  html: detail.bodyHtml,
  version: detail.hasCustomVersion ? detail.currentVersion : 0,
  isDraft: detail.hasCustomVersion && detail.versionStatus === 'draft',
})

/** Someone else saved a newer version than the one that was open here. */
const isRefusedAsOld = (result: ApiResult<unknown>) => !result.ok && result.error.code === 'CONTENT_CHANGED'

/** Which text this is, compared with what learners get. */
function describeVersion({ hasCustomVersion, versionStatus, currentVersion, ...template }: AdminTemplateDetail): string {
  if (!hasCustomVersion) return 'The built-in text. Nobody has changed it yet.'
  if (!template.sendable && !template.isCritical) return `Version ${currentVersion}. Nobody gets this text yet.`
  return versionStatus === 'draft'
    ? `Version ${currentVersion}, a draft. Learners still get the version published before it.`
    : `Version ${currentVersion}, published. Learners get this text.`
}

/** Reads or changes one email. Sign-in emails are read only, because their links must keep working. */
export function AdminTemplateEditor({ detail }: { detail: AdminTemplateDetail }) {
  const router = useRouter()
  const { toast } = useAdminToast()
  const latest = storedText(detail)
  /** What the text in the fields is based on. */
  const [base, setBase] = React.useState(latest)
  const [text, setText] = React.useState<TemplateText>({ subject: base.subject, html: base.html })
  const [errors, setErrors] = React.useState<TemplateTextErrors>({})
  const [saving, setSaving] = React.useState<SaveStatus | null>(null)
  const [isPublishing, setIsPublishing] = React.useState(false)
  const [testing, setTesting] = React.useState<TestTarget | null>(null)
  const [pausing, setPausing] = React.useState<PauseTarget | null>(null)
  const { formRef, showProblem } = useShowProblem()
  const htmlRef = React.useRef<HTMLTextAreaElement>(null)

  const isCampaign = detail.key === CAMPAIGN_TEMPLATE
  const isLocked = detail.isCritical || isCampaign
  const isEdited = text.subject !== base.subject || text.html !== base.html
  const isOutdated = latest.version > base.version
  const unknown = unknownNames(text)
  const { question } = useUnsavedQuestion(isEdited, {
    title: 'Leave without saving?',
    description: 'What you changed in this email will be lost.',
    confirmLabel: 'Leave',
  })

  const openLatest = () => {
    setBase(latest)
    setText({ subject: latest.subject, html: latest.html })
    setErrors({})
  }
  if (isOutdated && !isEdited) openLatest()

  /** The question about the newer version goes away with its buttons, so the keyboard moves on. */
  const settleVersion = (choose: () => void) => () => {
    choose()
    htmlRef.current?.focus()
  }

  const isComplete = () => {
    const found = checkTemplateText(text)
    setErrors(found)
    if (Object.keys(found).length === 0) return true
    showProblem()
    return false
  }

  const save = async (status: SaveStatus) => {
    setSaving(status)
    const result = await apiPatch<{
      message: string
      data: { subject_line: string; body_html: string; version: number }
    }>(`/api/admin/notifications/templates/${encodeURIComponent(detail.key)}`, {
      subjectLine: text.subject.trim(),
      bodyHtml: text.html,
      status,
      expectedVersion: base.version,
    })
    setSaving(null)
    if (result.ok) {
      const { subject_line: subject, body_html: html, version } = result.data.data
      setBase({ subject, html, version, isDraft: status === 'draft' })
      // The server cleans the HTML, so what is stored can differ from what was typed. A field that
      // changed while it was being saved keeps the newer text.
      setText((current) => ({
        subject: current.subject === text.subject ? subject : current.subject,
        html: current.html === text.html ? html : current.html,
      }))
      toast(result.data.message, 'success')
      router.refresh()
    } else if (isRefusedAsOld(result)) {
      // Brings the newer version, which the page then offers.
      router.refresh()
    }
    return result
  }

  const saveDraft = async () => {
    if (!isComplete()) return
    const result = await save('draft')
    if (!result.ok) toast(result.error.message, 'error')
  }

  const publish = async () => {
    const result = await save('published')
    if (result.ok || !isRefusedAsOld(result)) return result
    // Closes the dialog: what to do about the newer version is asked on the page.
    toast(result.error.message, 'error')
    return null
  }

  return (
    <div ref={formRef} className="space-y-6">
      <AdminPageHeader
        title={detail.name}
        description={detail.trigger}
        icon={FileText}
        actions={
          <>
            <AdminButton
              icon={Send}
              onClick={() => setTesting({ templateKey: detail.key, name: detail.name, draft: isLocked ? undefined : text })}
            >
              Send test
            </AdminButton>
            {detail.sendable && !isLocked && (
              <AdminButton
                icon={detail.isPaused ? Play : Pause}
                onClick={() =>
                  setPausing({ key: detail.key, name: detail.name, isPaused: Boolean(detail.isPaused) })
                }
              >
                {detail.isPaused ? 'Resume' : 'Pause'}
              </AdminButton>
            )}
          </>
        }
      />

      {isLocked && (
        <AdminAlert
          variant="info"
          title="Read only"
          description={
            isCampaign
              ? 'The text of a campaign is written in the broadcast itself. To pause every campaign, use its switch under Automations.'
              : 'People need this email to get into their account, so it cannot be changed or paused here.'
          }
        />
      )}
      {!detail.sendable && !isLocked && (
        <AdminAlert
          variant="warning"
          title={detail.notSendableReason ?? 'This template cannot be sent yet.'}
          description="You can still change the text and test it. Nobody gets it, and it cannot be picked for a broadcast."
        />
      )}
      {detail.isPaused && detail.sendable && (
        <AdminAlert variant="warning" title="This email is paused" description="Nobody gets it until you resume it." />
      )}
      {isOutdated && (
        <AdminAlert
          variant="warning"
          announce
          title="There is a newer version of this email"
          description={`Someone saved version ${latest.version} after you opened this page, so your text is not saved. Loading that version replaces your text. If you keep yours, you can save it as the next version.`}
          action={
            <div className="flex flex-wrap gap-2">
              <AdminButton size="sm" onClick={settleVersion(openLatest)}>
                Load the newer version
              </AdminButton>
              <AdminButton size="sm" variant="ghost" onClick={settleVersion(() => setBase(latest))}>
                Keep my text
              </AdminButton>
            </div>
          }
        />
      )}

      <AdminSection
        title="Text"
        description={describeVersion(detail)}
        meta={<TemplateStatus template={detail} />}
        actions={
          !isLocked && (
            <>
              <AdminButton
                size="sm"
                variant="ghost"
                keepsFocus
                disabled={!isEdited || saving !== null}
                onClick={() => {
                  setText({ subject: base.subject, html: base.html })
                  setErrors({})
                }}
              >
                Undo changes
              </AdminButton>
              <AdminButton
                size="sm"
                busy={saving === 'draft'}
                keepsFocus
                disabled={!isEdited || saving !== null}
                onClick={() => void saveDraft()}
              >
                Save draft
              </AdminButton>
              <AdminButton
                size="sm"
                variant="primary"
                keepsFocus
                disabled={(!isEdited && !base.isDraft) || saving !== null}
                onClick={() => isComplete() && setIsPublishing(true)}
              >
                Publish
              </AdminButton>
            </>
          )
        }
      >
        <TemplateFields text={text} onChange={setText} errors={errors} readOnly={isLocked} htmlRef={htmlRef} wide />
      </AdminSection>

      <AdminSendTestEmailModal target={testing} onClose={() => setTesting(null)} />
      <TemplatePauseDialog
        target={pausing}
        onClose={() => setPausing(null)}
        onDone={(message) => {
          toast(message, 'success')
          router.refresh()
        }}
      />
      <AdminConfirmDialog
        open={isPublishing}
        onOpenChange={setIsPublishing}
        title={`Publish “${detail.name}”?`}
        description={
          detail.sendable
            ? 'Everyone who gets this email from now on gets this text. Emails that already went out stay as they are.'
            : 'This becomes the current text. Nobody gets it until the learner site can send this template.'
        }
        confirmLabel="Publish"
        onConfirm={publish}
      >
        {unknown.length > 0 && (
          <AdminAlert
            variant="warning"
            title={`Nothing fills in ${unknown.map((name) => `{{${name}}}`).join(', ')}`}
            description="Learners could see an empty space there, or the email could fail. Check the spelling first."
          />
        )}
      </AdminConfirmDialog>
      {question}
    </div>
  )
}
