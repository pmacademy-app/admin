'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import type { ContactMessage, ContactStatus } from '@/components/admin/communications/contact-message'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { apiPatch } from '@/lib/api/client'

type Edits = Partial<Pick<ContactMessage, 'status' | 'notes'>>

/** What the server said last about a message, until the list is read again. */
interface NewerThanList {
  listed: ContactMessage
  edits: Edits
}

const isSameVersion = (a: ContactMessage, b: ContactMessage) =>
  a.id === b.id && a.status === b.status && a.notes === b.notes

/**
 * The messages with every status change applied at once. A change the server refuses is taken
 * back, so the list never shows something that was not saved. When it was refused because
 * someone else changed the message, their version is shown.
 */
export function useContactMessages(loaded: ContactMessage[]) {
  const router = useRouter()
  const { toast } = useAdminToast()
  const [newer, setNewer] = React.useState<Record<string, NewerThanList>>({})
  const [saving, setSaving] = React.useState<{ id: string; status?: ContactStatus } | null>(null)

  const [list, setList] = React.useState(loaded)
  if (loaded !== list) {
    setList(loaded)
    // A list that was read before the change still has the old message.
    setNewer((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([, { listed }]) => loaded.some((message) => isSameVersion(message, listed)))
      )
    )
  }

  const messages = loaded.map((message) => ({
    ...message,
    ...newer[message.id]?.edits,
    ...(saving?.id === message.id && saving.status && { status: saving.status }),
  }))

  const update = async (message: ContactMessage, changes: Edits, doneText: string): Promise<boolean> => {
    if (saving) return false
    const listed = loaded.find(({ id }) => id === message.id) ?? message
    const remember = (edits: Edits) =>
      setNewer((current) => ({
        ...current,
        [message.id]: { listed, edits: { ...current[message.id]?.edits, ...edits } },
      }))

    setSaving({ id: message.id, status: changes.status })
    // Only what changes, with what was on screen, so nothing of another admin is undone.
    const result = await apiPatch<unknown>('/api/admin/contact', {
      messageId: message.id,
      ...(changes.status && { status: changes.status, expectedStatus: message.status }),
      ...(changes.notes !== undefined && { adminNotes: changes.notes, expectedNotes: message.notes }),
    })
    setSaving(null)
    if (!result.ok) {
      const current = result.error.extra?.current as { status: ContactStatus; adminNotes: string } | undefined
      if (current) remember({ status: current.status, notes: current.adminNotes })
      toast(`Not saved. ${result.error.message}`, 'error')
      return false
    }
    remember(changes)
    toast(doneText, 'success')
    // The number of new messages in the menu comes from the server.
    router.refresh()
    return true
  }

  /** Shows a status that was saved for many messages at once, before the list is read again. */
  const applyStatus = (ids: string[], status: ContactStatus) => {
    setNewer((current) => ({
      ...current,
      ...Object.fromEntries(
        loaded
          .filter(({ id }) => ids.includes(id))
          .map((listed) => [listed.id, { listed, edits: { ...current[listed.id]?.edits, status } }])
      ),
    }))
    router.refresh()
  }

  return { messages, savingId: saving?.id ?? null, update, applyStatus }
}
