'use client'

import * as React from 'react'
import type { ContactMessage } from '@/components/admin/communications/contact-message'

interface Draft {
  messageId: string
  text: string
  /** The saved notes when the typing began. */
  basedOn: string
}

/** The notes of the open message, with what was typed and not saved yet. */
export function useTypedNotes(message: ContactMessage | null) {
  const [stored, setStored] = React.useState<Draft | null>(null)
  const draft = stored?.messageId === message?.id ? stored : null
  const saved = message?.notes ?? ''
  const text = draft?.text ?? saved
  // Spaces around the text are not stored, so they are not a change.
  const isUnsaved = text.trim() !== saved.trim()

  return {
    text,
    isUnsaved,
    /** Someone else saved other notes since the typing began. */
    isOutdated: isUnsaved && draft !== null && draft.basedOn !== saved,
    write: (next: string) => {
      if (!message) return
      setStored(next === saved ? null : { messageId: message.id, text: next, basedOn: draft?.basedOn ?? saved })
    },
    discard: () => setStored(null),
    /** Keeps what was typed while the save was on its way. */
    markSaved: (messageId: string, savedText: string) =>
      setStored((current) => {
        if (current?.messageId !== messageId) return current
        return current.text.trim() === savedText ? null : { ...current, basedOn: savedText }
      }),
  }
}

export type TypedNotes = ReturnType<typeof useTypedNotes>
