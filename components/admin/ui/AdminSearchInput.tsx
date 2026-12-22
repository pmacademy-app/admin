'use client'

import * as React from 'react'
import { Search, X } from 'lucide-react'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { cn } from '@/lib/utils'

export interface AdminSearchInputProps {
  value: string
  /** Called once typing pauses, on Enter, and when the field is cleared. */
  onValueChange: (value: string) => void
  placeholder?: string
  debounceMs?: number
  id?: string
  className?: string
  /** Say what is searched: "Search learners". Defaults to the placeholder. */
  'aria-label'?: string
}

/**
 * A search field that waits for a pause in typing. `value` often comes back slowly, from a URL
 * the server has to answer first: the answer to an earlier keystroke never overwrites newer
 * typing, while a change made elsewhere ("Clear filters") does replace what is in the field.
 */
export function AdminSearchInput({
  value,
  onValueChange,
  placeholder = 'Search…',
  debounceMs = 250,
  id,
  className,
  'aria-label': ariaLabel = placeholder,
}: AdminSearchInputProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [draft, setDraft] = React.useState(value)
  const [seenValue, setSeenValue] = React.useState(value)
  /** What was sent and has not come back as `value` yet, oldest first. */
  const [unanswered, setUnanswered] = React.useState<string[]>([])

  if (value !== seenValue) {
    setSeenValue(value)
    // Pages trim what they put in the URL.
    const answered = unanswered.findLastIndex((query) => query.trim() === value.trim())
    setUnanswered(answered === -1 ? [] : unanswered.slice(answered + 1))
    if (answered === -1) setDraft(value)
  }

  const isSent = draft === (unanswered.at(-1) ?? value)

  const send = (query: string) => {
    if (query === (unanswered.at(-1) ?? value)) return
    setUnanswered([...unanswered, query])
    onValueChange(query)
  }
  const sendDraft = React.useEffectEvent(() => send(draft))

  React.useEffect(() => {
    if (isSent) return
    const timer = setTimeout(() => sendDraft(), debounceMs)
    return () => clearTimeout(timer)
  }, [draft, isSent, debounceMs])

  return (
    <div className={cn('relative min-w-0', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-admin-fg-subtle"
      />
      <AdminInput
        ref={inputRef}
        id={id}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') send(draft)
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="pl-9 pr-10 [&::-webkit-search-cancel-button]:hidden"
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setDraft('')
            send('')
            inputRef.current?.focus()
          }}
          aria-label="Clear search"
          className="focus-inset absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center rounded-lg text-admin-fg-subtle transition-colors hover:text-admin-fg"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  )
}
