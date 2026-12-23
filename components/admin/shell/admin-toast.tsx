'use client'

import * as React from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'
import { ADMIN_TONES, type AdminTone } from '@/components/admin/ui/tones'
import { cn } from '@/lib/utils'

type ToastVariant = 'success' | 'error' | 'info'

interface Toast {
  id: number
  variant: ToastVariant
  message: string
}

interface AdminToastContextValue {
  toast: (message: string, variant?: ToastVariant) => void
}

const AdminToastContext = React.createContext<AdminToastContextValue | null>(null)

/** Errors stay longer: they say what to do next, and that takes longer to read. */
const VARIANTS: Record<ToastVariant, { icon: React.ElementType; tone: AdminTone; durationMs: number }> = {
  success: { icon: CheckCircle2, tone: 'success', durationMs: 4_000 },
  info: { icon: Info, tone: 'info', durationMs: 4_000 },
  error: { icon: AlertCircle, tone: 'danger', durationMs: 10_000 },
}

const MAX_SHOWN = 4

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const { icon: Icon, tone, durationMs } = VARIANTS[toast.variant]
  // The clock stops while someone reads it with the pointer on it, or tabs into it.
  const [held, setHeld] = React.useState(false)
  const dismiss = React.useEffectEvent(onDismiss)

  React.useEffect(() => {
    if (held) return
    const timer = setTimeout(() => dismiss(), durationMs)
    return () => clearTimeout(timer)
  }, [held, durationMs])

  return (
    <div
      role={toast.variant === 'error' ? 'alert' : undefined}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={cn(
        'pointer-events-auto flex items-start gap-2.5 rounded-xl border py-1 pl-3 pr-1 text-admin-fg shadow-popover transition-[translate,opacity] duration-200 ease-out starting:translate-y-2 starting:opacity-0',
        ADMIN_TONES[tone].surface
      )}
    >
      <Icon aria-hidden="true" className={cn('mt-2.5 size-4 shrink-0', ADMIN_TONES[tone].text)} />
      <p className="min-w-0 flex-1 py-2 text-xs font-medium leading-5 [overflow-wrap:anywhere]">{toast.message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-admin-fg-muted transition-colors hover:text-admin-fg"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}

export function AdminToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([])
  const idRef = React.useRef(0)

  const dismiss = (id: number) => setToasts((prev) => prev.filter((toast) => toast.id !== id))

  const toast = React.useCallback((message: string, variant: ToastVariant = 'info') => {
    idRef.current += 1
    const next = { id: idRef.current, variant, message }
    setToasts((prev) => [...prev, next].slice(-MAX_SHOWN))
  }, [])

  const value = React.useMemo(() => ({ toast }), [toast])

  return (
    <AdminToastContext.Provider value={value}>
      {children}
      {/* Above the tab bar on phones. Always there, so a new message is read out. */}
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-60 flex flex-col gap-2 sm:left-auto sm:w-96 md:bottom-4"
      >
        {toasts.map((item) => (
          <ToastCard key={item.id} toast={item} onDismiss={() => dismiss(item.id)} />
        ))}
      </div>
    </AdminToastContext.Provider>
  )
}

export function useAdminToast() {
  const ctx = React.useContext(AdminToastContext)
  if (!ctx) {
    throw new Error('useAdminToast must be used within an AdminToastProvider')
  }
  return ctx
}
