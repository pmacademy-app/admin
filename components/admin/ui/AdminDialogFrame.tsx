'use client'

import * as React from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { useAdminShell } from '@/components/admin/shell/admin-shell-context'
import { cn } from '@/lib/utils'

const FIELD_SELECTOR =
  'input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled)'

/** Open frames, the topmost last, and the Escape presses one of them already answered. */
const openFrames: object[] = []
const answeredEscapes = new WeakSet<Event>()

/**
 * Two dialogs can be open side by side in the React tree (a drawer, and the confirmation a
 * button in it opened). Base UI only links dialogs that are nested, so one Escape press would
 * close both. This lets only the topmost one answer.
 */
function useTopmostEscape(open: boolean) {
  const [token] = React.useState(() => ({}))

  React.useEffect(() => {
    if (!open) return
    openFrames.push(token)
    return () => {
      openFrames.splice(openFrames.indexOf(token), 1)
    }
  }, [open, token])

  return (event: Event) => {
    // A list open inside the dialog closes first and marks the press as used.
    if (event.defaultPrevented) return false
    if (answeredEscapes.has(event) || openFrames.at(-1) !== token) return false
    answeredEscapes.add(event)
    return true
  }
}

/**
 * Keeps a dialog above the on-screen keyboard. Browsers lay the keyboard over the page rather
 * than resizing it, which would hide the footer of a sheet docked to the bottom.
 */
function useKeyboardInset(open: boolean, ref: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const visual = window.visualViewport
    if (!open || !visual) return
    const update = () => {
      const covered = window.innerHeight - visual.height - visual.offsetTop
      ref.current?.style.setProperty('bottom', `${Math.max(0, Math.round(covered))}px`)
    }
    update()
    visual.addEventListener('resize', update)
    visual.addEventListener('scroll', update)
    return () => {
      visual.removeEventListener('resize', update)
      visual.removeEventListener('scroll', update)
    }
  }, [open, ref])
}

/**
 * A control that goes away takes the keyboard with it, and the next Tab starts behind the dialog.
 * Base UI only notices in browsers that report the loss, which Firefox and Safari do not.
 */
function useKeepFocusInside(open: boolean, popupRef: React.RefObject<HTMLElement | null>) {
  const lastFocused = React.useRef<Element | null>(null)

  React.useLayoutEffect(() => {
    if (!open || !lastFocused.current || lastFocused.current.isConnected) return
    lastFocused.current = null
    if (document.activeElement === document.body) popupRef.current?.focus({ preventScroll: true })
  })

  return (event: React.FocusEvent) => {
    // Focus inside a dialog that this one opened bubbles up to here as well.
    if (event.currentTarget.contains(event.target)) lastFocused.current = event.target
  }
}

/**
 * Callers clear their selection to close a dialog, which empties its title and body. This
 * keeps the last open content on screen while the closing animation runs.
 */
const FreezeWhileClosing = React.memo(
  function FreezeWhileClosing({ children }: { open: boolean; children: React.ReactNode }) {
    return <>{children}</>
  },
  (_previous, next) => !next.open
)

const PLACEMENT = {
  center: {
    viewport: 'items-end justify-center pt-8 sm:items-center sm:p-6',
    popup:
      'max-h-full w-full rounded-t-2xl sm:rounded-2xl max-sm:data-starting-style:translate-y-full max-sm:data-ending-style:translate-y-full sm:data-starting-style:scale-[0.97] sm:data-starting-style:opacity-0 sm:data-ending-style:scale-[0.97] sm:data-ending-style:opacity-0',
  },
  right: {
    viewport: 'items-stretch justify-end',
    popup: 'h-full w-full data-starting-style:translate-x-full data-ending-style:translate-x-full',
  },
  left: {
    viewport: 'items-stretch justify-start',
    popup: 'h-full w-full data-starting-style:-translate-x-full data-ending-style:-translate-x-full',
  },
} as const

export interface AdminDialogFrameProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
  /** Buttons. Stays in view while the body scrolls. */
  footer?: React.ReactNode
  /** Work is in progress: nothing closes the dialog until this is false again. */
  busy?: boolean
  /** Gets focus on opening. Defaults to the first field in the body, then the first button. */
  initialFocus?: React.RefObject<HTMLElement | null>
  /**
   * Gets focus on closing, or `null` for what had it before the dialog opened. Give it a control or
   * a heading: of a container, Base UI focuses the first control inside.
   */
  finalFocus?: () => HTMLElement | null
  placement?: keyof typeof PLACEMENT
  /** An alert asks for a decision: no close button, and a press outside does nothing. */
  alert?: boolean
  className?: string
  bodyClassName?: string
  /** The part that scrolls. */
  bodyRef?: React.RefObject<HTMLDivElement | null>
}

/**
 * What AdminModal, AdminDrawer and AdminConfirmDialog share: focus trap and return, Escape and
 * outside press, scroll lock, labelling, the header, scrolling body and pinned footer. Use one
 * of those three in a page, not this.
 */
export function AdminDialogFrame({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  busy = false,
  initialFocus,
  finalFocus,
  placement = 'center',
  alert = false,
  className,
  bodyClassName,
  bodyRef: givenBodyRef,
}: AdminDialogFrameProps) {
  const shellRef = useAdminShell()
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const popupRef = React.useRef<HTMLDivElement>(null)
  const ownBodyRef = React.useRef<HTMLDivElement>(null)
  const bodyRef = givenBodyRef ?? ownBodyRef
  const answersEscape = useTopmostEscape(open)
  const rememberFocus = useKeepFocusInside(open, popupRef)
  useKeyboardInset(open, viewportRef)

  const handleOpenChange = (next: boolean, details: Dialog.Root.ChangeEventDetails) => {
    const ignored = details.reason === 'escape-key' && !answersEscape(details.event)
    if (!next && (busy || ignored)) {
      details.cancel()
      return
    }
    onOpenChange(next)
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange} disablePointerDismissal={alert}>
      <Dialog.Portal container={shellRef ?? undefined}>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-admin-fg/45 transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-150" />
        <Dialog.Viewport
          ref={viewportRef}
          className={cn('fixed inset-0 z-50 flex overflow-hidden', PLACEMENT[placement].viewport)}
        >
          <Dialog.Popup
            ref={popupRef}
            onFocus={rememberFocus}
            role={alert ? 'alertdialog' : 'dialog'}
            aria-modal="true"
            aria-busy={busy || undefined}
            // A touch opens the dialog without focusing a field, so the keyboard stays down.
            initialFocus={
              initialFocus ??
              ((openedBy) =>
                openedBy === 'touch' ||
                (bodyRef.current?.querySelector<HTMLElement>(FIELD_SELECTOR) ?? true))
            }
            finalFocus={finalFocus}
            className={cn(
              'flex min-h-0 flex-col overflow-hidden bg-admin-surface text-admin-fg shadow-overlay outline-none transition-[translate,scale,opacity] duration-200 ease-out data-ending-style:pointer-events-none data-ending-style:duration-150',
              PLACEMENT[placement].popup,
              className
            )}
          >
            <FreezeWhileClosing open={open}>
              <div
                className={cn(
                  'flex shrink-0 items-start justify-between gap-4 px-5 pt-5',
                  !alert && 'border-b border-admin-border pb-4'
                )}
              >
                <div className="min-w-0 space-y-1">
                  <Dialog.Title className="text-base font-semibold text-admin-fg text-balance [overflow-wrap:anywhere]">
                    {title}
                  </Dialog.Title>
                  {description && (
                    <Dialog.Description
                      render={<div />}
                      className="text-sm leading-relaxed text-admin-fg-muted [overflow-wrap:anywhere]"
                    >
                      {description}
                    </Dialog.Description>
                  )}
                </div>
                {!alert && (
                  <Dialog.Close
                    disabled={busy}
                    aria-label="Close"
                    className="-mr-2 -mt-2 inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-admin-fg-muted transition-colors hover:bg-admin-surface-raised hover:text-admin-fg disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X aria-hidden="true" className="size-4.5" />
                  </Dialog.Close>
                )}
              </div>

              {children && (
                <div
                  ref={bodyRef}
                  // `relative` holds hidden inputs and labels. Without it they are placed on the screen,
                  // far below it, and the browser slides the whole dialog up to reach a focused one.
                  className={cn(
                    'relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4',
                    alert && 'pb-0',
                    !footer && 'pb-[calc(1rem+env(safe-area-inset-bottom))]',
                    bodyClassName
                  )}
                >
                  {children}
                </div>
              )}

              {footer && (
                <div
                  className={cn(
                    'flex shrink-0 flex-col-reverse gap-2 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end',
                    alert ? 'pt-5' : 'border-t border-admin-border pt-3.5'
                  )}
                >
                  {footer}
                </div>
              )}
            </FreezeWhileClosing>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
