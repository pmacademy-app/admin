'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import type { ContactMessage, ContactStatus } from '@/components/admin/communications/contact-message'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { apiPatch } from '@/lib/api/client'

type Edits = Partial<Pick<ContactMessage, 'status' | 'notes'>>

/**
 * The messages with every change applied at once. A change the server refuses is taken back, so
 * the list never shows something that was not saved.
 */
export function useContactMessages(loaded: ContactMessage[]) {
  const router = useRouter()
  const { toast } = useAdminToast()
  const [edits, setEdits] = React.useState<Record<string, Edits>>({})
  const [savingId, setSavingId] = React.useState<string | null>(null)

  const messages = React.useMemo(() => loaded.map((message) => ({ ...message, ...edits[message.id] })), [loaded, edits])

  const update = async (message: ContactMessage, changes: Edits, doneText: string): Promise<boolean> => {
    if (savingId) return false
    const before = edits[message.id]
    const status: ContactStatus = changes.status ?? message.status
    setEdits((current) => ({ ...current, [message.id]: { ...before, ...changes } }))
    setSavingId(message.id)
    const result = await apiPatch<unknown>('/api/admin/contact', {
      messageId: message.id,
      status,
      ...(changes.notes === undefined ? {} : { adminNotes: changes.notes }),
    })
    setSavingId(null)
    if (!result.ok) {
      setEdits((current) => ({ ...current, [message.id]: before ?? {} }))
      toast(`Not saved. ${result.error.message}`, 'error')
      return false
    }
    toast(doneText, 'success')
    // The number of new messages in the menu comes from the server.
    router.refresh()
    return true
  }

  return { messages, savingId, update }
}
