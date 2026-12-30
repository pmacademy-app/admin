'use client'

import * as React from 'react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { apiPost } from '@/lib/api/client'

/** The ticked rows. A new `view` (page or filter) clears them, and only rows on screen count. */
export function useSelection(view: string, shownIds: string[]) {
  const [state, setState] = React.useState<{ view: string; ids: string[] }>({ view, ids: [] })
  if (state.view !== view) setState({ view, ids: [] })
  const selected = state.view === view ? shownIds.filter((id) => state.ids.includes(id)) : []
  const set = (ids: string[]) => setState({ view, ids })
  return {
    selected,
    set,
    toggle: (id: string) => set(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id]),
    /** Keeps ticked what was not changed. */
    drop: (ids: string[]) =>
      setState((current) => ({ ...current, ids: current.ids.filter((id) => !ids.includes(id)) })),
  }
}

export interface BulkAnswer {
  changed: string[]
  left: string[]
  failed: string[]
  message: string
}

/** Sends one change for many rows and says how many really changed. */
export function useBulkRequest() {
  const { toast } = useAdminToast()
  const [busy, setBusy] = React.useState(false)

  const send = async (url: string, body: object): Promise<BulkAnswer | null> => {
    setBusy(true)
    const result = await apiPost<BulkAnswer>(url, body)
    setBusy(false)
    if (!result.ok) {
      toast(result.error.message, 'error')
      return null
    }
    const { changed, failed, message } = result.data
    toast(message, failed.length > 0 ? 'error' : changed.length > 0 ? 'success' : 'info')
    return result.data
  }

  return { busy, send }
}

export function RowCheckbox({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return (
    <label className="-m-2 flex shrink-0 cursor-pointer p-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        className="size-4 cursor-pointer accent-admin-accent"
      />
    </label>
  )
}

/** "Select all" and, once something is ticked, what can be done with it (`children`). */
export function BulkBar({
  total,
  what = '',
  count,
  onToggleAll,
  children,
}: {
  total: number
  /** Which rows can be selected, when it is not all of them. */
  what?: string
  count: number
  onToggleAll: () => void
  children: React.ReactNode
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const had = React.useRef({ count, total })

  // The bulk button leaves with the selection, and the bar with the last row. Either would drop the keyboard.
  React.useEffect(() => {
    const isGone = (had.current.count > 0 && count === 0) || (had.current.total > 0 && total === 0)
    had.current = { count, total }
    if (!isGone || document.activeElement !== document.body) return
    const target = ref.current?.querySelector('button') ?? ref.current
    target?.focus({ preventScroll: true })
  }, [count, total])

  if (total === 0) {
    return (
      <div ref={ref} tabIndex={-1} className="sr-only">
        Nothing left to select.
      </div>
    )
  }
  return (
    <div ref={ref} className="flex flex-wrap items-center gap-2">
      <AdminButton size="sm" variant="ghost" onClick={onToggleAll}>
        {count === total ? 'Clear selection' : `Select all ${total}${what && ` ${what}`} on this page`}
      </AdminButton>
      {count > 0 && children}
    </div>
  )
}
