'use client'

import React, { useState } from 'react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { NAME_UNKNOWN } from '@/components/admin/moderation/moderation-status'
import type { ApiResult } from '@/lib/api/client'
import type { TestimonialItem } from '@/lib/admin/feedback-service'

/** The longest text the server accepts. */
const MAX_LENGTH = 3000

interface TestimonialEditDialogProps {
  /** The dialog is open while there is one. */
  testimonial: TestimonialItem | null
  onClose: () => void
  onSave: (testimonial: TestimonialItem, content: string) => Promise<ApiResult<unknown>>
}

export function TestimonialEditDialog({ testimonial, onClose, onSave }: TestimonialEditDialogProps) {
  const [content, setContent] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [seenId, setSeenId] = useState(testimonial?.id)
  if (testimonial?.id !== seenId) {
    setSeenId(testimonial?.id)
    setContent(testimonial?.content ?? '')
    setError(null)
  }

  const save = async () => {
    if (!testimonial) return
    if (!content.trim()) {
      setError('Write the testimonial text.')
      return
    }
    setBusy(true)
    const result = await onSave(testimonial, content.trim())
    setBusy(false)
    if (result.ok) onClose()
    else setError(result.error.message)
  }

  return (
    <AdminModal
      open={testimonial !== null}
      onClose={onClose}
      title="Edit testimonial"
      description={testimonial && (testimonial.authorLookupFailed ? NAME_UNKNOWN : `From ${testimonial.authorName}`)}
      busy={busy}
      footer={
        <>
          <AdminButton disabled={busy} onClick={onClose}>
            Cancel
          </AdminButton>
          <AdminButton variant="primary" busy={busy} onClick={save}>
            Save
          </AdminButton>
        </>
      }
    >
      <AdminField
        label="Text"
        hint={testimonial?.isPublished ? 'It is on the website, so the change shows there too.' : undefined}
        error={error}
        required
      >
        <AdminTextarea
          rows={7}
          maxLength={MAX_LENGTH}
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
      </AdminField>
    </AdminModal>
  )
}
