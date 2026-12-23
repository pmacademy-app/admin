'use client'

import { useUnsavedQuestion } from '@/components/admin/communications/use-unsaved-question'

/**
 * Asks before a dialog with unsaved text goes away: by Escape, a press outside, its own
 * buttons, a link, browser Back, or the browser tab. Close the dialog with `close`, and render
 * `question` next to it.
 */
export function useCloseGuard(
  hasUnsavedText: boolean,
  /** Really closes the dialog. */
  onClose: () => void,
  /** What is lost. */
  description = 'What you wrote here will be lost.'
) {
  const { askBefore, question } = useUnsavedQuestion(
    hasUnsavedText,
    { title: 'Close without saving?', description, confirmLabel: 'Close without saving' },
    onClose
  )
  return { close: () => askBefore(), question }
}
