'use client'

import * as React from 'react'
import { EmailFrame } from '@/components/admin/communications/EmailPreview'
import { AdminInput, AdminSelect, AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { cn } from '@/lib/utils'
import {
  findUnknownVariables,
  TEMPLATE_SAMPLE_VARIABLES,
  TEMPLATE_VARIABLE_CATALOG,
} from '@/lib/admin/template-variables'

export interface TemplateText {
  subject: string
  html: string
}

export type TemplateTextErrors = Partial<Record<keyof TemplateText, string>>

const KNOWN_NAMES = TEMPLATE_VARIABLE_CATALOG.map(({ name }) => name)

/** Fills in example values, so the preview reads like a real email. */
export const withSampleValues = (text: string) =>
  text.replace(/\{\{\s*(\w+)\s*\}\}/g, (token, name: string) =>
    name in TEMPLATE_SAMPLE_VARIABLES ? String(TEMPLATE_SAMPLE_VARIABLES[name]) : token
  )

export function checkTemplateText({ subject, html }: TemplateText): TemplateTextErrors {
  return {
    ...(subject.trim() ? {} : { subject: 'Add a subject line.' }),
    ...(html.trim() ? {} : { html: 'Add the HTML of the email.' }),
  }
}

/** Names in double braces that nothing fills in. Usually a typing mistake. */
export const unknownNames = ({ subject, html }: TemplateText) => findUnknownVariables(`${subject}\n${html}`, KNOWN_NAMES)

export interface TemplateFieldsProps {
  text: TemplateText
  onChange: (text: TemplateText) => void
  errors: TemplateTextErrors
  readOnly?: boolean
  /** Puts the preview beside the HTML on a wide screen. */
  wide?: boolean
  htmlRef?: React.RefObject<HTMLTextAreaElement | null>
}

/** Subject and HTML of an email, with a live preview and a way to insert personal values. */
export function TemplateFields({
  text,
  onChange,
  errors,
  readOnly = false,
  wide = false,
  htmlRef: givenHtmlRef,
}: TemplateFieldsProps) {
  const subjectRef = React.useRef<HTMLInputElement>(null)
  const ownHtmlRef = React.useRef<HTMLTextAreaElement>(null)
  const htmlRef = givenHtmlRef ?? ownHtmlRef
  const [target, setTarget] = React.useState<keyof TemplateText>('html')
  const unknown = unknownNames(text)

  /** Puts the value where the cursor was last. */
  const insert = (name: string) => {
    const field = target === 'subject' ? subjectRef.current : htmlRef.current
    const token = `{{${name}}}`
    const current = text[target]
    const start = field?.selectionStart ?? current.length
    onChange({ ...text, [target]: current.slice(0, start) + token + current.slice(field?.selectionEnd ?? start) })
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  return (
    <div className="space-y-4">
      <AdminField label="Subject" required={!readOnly} error={errors.subject}>
        <AdminInput
          ref={subjectRef}
          value={text.subject}
          readOnly={readOnly}
          maxLength={300}
          onFocus={() => setTarget('subject')}
          onChange={(event) => onChange({ ...text, subject: event.target.value })}
        />
      </AdminField>

      {!readOnly && (
        <AdminField
          label="Insert a personal value"
          hint={`Goes where your cursor was in the ${target === 'subject' ? 'subject' : 'HTML'}. Each person sees their own.`}
        >
          <AdminSelect value="" onChange={(event) => insert(event.target.value)} className="sm:max-w-sm">
            <option value="" disabled>
              Choose a value
            </option>
            {TEMPLATE_VARIABLE_CATALOG.map(({ name, description }) => (
              <option key={name} value={name}>
                {description} ({name})
              </option>
            ))}
          </AdminSelect>
        </AdminField>
      )}

      <div className={cn('grid gap-4', wide && 'xl:grid-cols-2')}>
        <AdminField
          label="HTML"
          required={!readOnly}
          error={errors.html}
          hint={
            unknown.length > 0
              ? `Nothing fills in ${unknown.map((name) => `{{${name}}}`).join(', ')}. Check the spelling.`
              : undefined
          }
        >
          <AdminTextarea
            ref={htmlRef}
            value={text.html}
            readOnly={readOnly}
            spellCheck={false}
            onFocus={() => setTarget('html')}
            onChange={(event) => onChange({ ...text, html: event.target.value })}
            className={cn('font-mono text-xs', wide ? 'h-96 xl:h-[36rem]' : 'h-56')}
          />
        </AdminField>
        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold text-admin-fg">Preview with example values</p>
          <EmailFrame html={withSampleValues(text.html)} className={wide ? 'xl:h-[36rem]' : 'h-72'} />
        </div>
      </div>
    </div>
  )
}
