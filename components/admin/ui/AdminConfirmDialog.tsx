'use client'

import * as React from 'react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { AdminDialogFrame } from '@/components/admin/ui/AdminDialogFrame'
import { AdminField } from '@/components/admin/ui/AdminField'

const FALLBACK_ERROR = 'That did not work. Please try again.'
const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.'

/** Why the action failed, from what `onConfirm` resolved to. `null` when it succeeded. */
function resultError(result: unknown): string | null {
  if (typeof result !== 'object' || result === null) return null
  const { ok, error } = result as { ok?: unknown; error?: unknown }
  if (typeof error === 'string' && error) return error
  if (ok !== false) return null
  const message = (error as { message?: unknown } | undefined)?.message
  return typeof message === 'string' && message ? message : FALLBACK_ERROR
}

/** `fetch` rejects with a TypeError when the request never got an answer. */
function thrownError(error: unknown): string {
  if (error instanceof TypeError) return NETWORK_ERROR
  return error instanceof Error && error.message ? error.message : FALLBACK_ERROR
}

export interface AdminConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** What will happen, and whether it can be undone. */
  description?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'default' | 'danger'
  /** Older spelling of `tone="danger"`. */
  destructive?: boolean
  /** The person has to type this exact text before the confirm button works. */
  confirmText?: string
  /**
   * Runs on confirm. While a returned promise is pending the dialog shows progress and cannot
   * be closed. It closes on success. It stays open with the message when the promise rejects,
   * or resolves to `{ error: string }` or a failed `ApiResult` (`{ ok: false, error }`).
   */
  onConfirm?: () => unknown
  onCancel?: () => void
  /** Extra content under the description, such as a password field. Must not contain a form. */
  children?: React.ReactNode
  /** Keeps the confirm button off, for example until a field in `children` is filled. */
  confirmDisabled?: boolean
  /** Starts on Cancel, not on the first field. For a field that can come and go while the dialog opens. */
  initialFocus?: 'cancel'
  /** Gets focus on closing, for when the button that asked is gone by then. `null` returns to it. */
  finalFocus?: () => HTMLElement | null
}

/** Asks before an action that is hard to undo. Enter in a field confirms, Escape cancels. */
export function AdminConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  tone = destructive ? 'danger' : 'default',
  confirmText,
  onConfirm,
  onCancel,
  children,
  confirmDisabled = false,
  initialFocus,
  finalFocus,
}: AdminConfirmDialogProps) {
  const formId = React.useId()
  const cancelRef = React.useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [typed, setTyped] = React.useState('')
  const currentRun = React.useRef<symbol | null>(null)

  const [wasOpen, setWasOpen] = React.useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setBusy(false)
    setError(null)
    setTyped('')
  }

  // A caller may close the dialog, or open it for something else, before the promise settles.
  // The old answer must not close or fail the new question.
  React.useEffect(() => {
    if (!open) currentRun.current = null
  }, [open])
  React.useEffect(
    () => () => {
      currentRun.current = null
    },
    []
  )

  const blocked = confirmDisabled || (confirmText !== undefined && typed.trim() !== confirmText)

  const handleConfirm = async () => {
    if (blocked || busy) return
    const run = Symbol('confirm')
    currentRun.current = run
    setError(null)

    let failure: string | null
    try {
      const result = onConfirm?.()
      if (result instanceof Promise) {
        setBusy(true)
        failure = resultError(await result)
      } else {
        failure = resultError(result)
      }
    } catch (thrown) {
      failure = thrownError(thrown)
    }

    if (currentRun.current !== run) return
    setBusy(false)
    if (failure) setError(failure)
    else onOpenChange(false)
  }

  const hasBody = Boolean(children || error || confirmText !== undefined)

  return (
    <AdminDialogFrame
      alert
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      busy={busy}
      initialFocus={initialFocus === 'cancel' ? cancelRef : undefined}
      finalFocus={finalFocus}
      className="sm:max-w-md"
      bodyClassName={hasBody ? undefined : 'hidden'}
      footer={
        <>
          <AdminButton
            ref={cancelRef}
            disabled={busy}
            onClick={() => {
              onCancel?.()
              onOpenChange(false)
            }}
          >
            {cancelLabel}
          </AdminButton>
          <AdminButton
            type="submit"
            form={formId}
            variant={tone === 'danger' ? 'danger' : 'primary'}
            busy={busy}
            disabled={blocked}
          >
            {confirmLabel}
          </AdminButton>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void handleConfirm()
        }}
        className="space-y-4"
      >
        {children}
        {confirmText !== undefined && (
          <AdminField label={`Type ${confirmText} to confirm`}>
            <AdminInput
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              readOnly={busy}
            />
          </AdminField>
        )}
        {error && <AdminAlert variant="danger" announce title={error} />}
      </form>
    </AdminDialogFrame>
  )
}
