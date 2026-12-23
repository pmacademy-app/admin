'use client'

import * as React from 'react'
import { Check, Loader2, Search, X } from 'lucide-react'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { useRemoteSearch } from '@/components/admin/ui/use-remote-search'
import { apiGet } from '@/lib/api/client'
import type { AdminUsersQueryResponse } from '@/lib/api/contracts/admin'
import { cn } from '@/lib/utils'

export interface SelectedUser {
  id: string
  name?: string | null
  email?: string | null
  username?: string | null
}

export interface AdminUserMultiSelectPickerProps {
  selectedUsers: SelectedUser[]
  onChange: (users: SelectedUser[]) => void
  /** Choosing someone replaces the current choice and closes the list. */
  singleSelect?: boolean
  placeholder?: string
  disabled?: boolean
  /** Not needed inside an AdminField. */
  'aria-label'?: string
}

const displayName = (user: SelectedUser) => user.name || user.email || user.username || 'Unnamed learner'

/** On a touch screen the click comes a moment after the finger is lifted. */
const CLICK_WAIT_MS = 300

async function searchUsers(query: string, signal: AbortSignal): Promise<SelectedUser[] | null> {
  const result = await apiGet<AdminUsersQueryResponse>(
    `/api/admin/users?search=${encodeURIComponent(query)}&limit=8`,
    { signal }
  )
  if (!result.ok || !result.data.success || !Array.isArray(result.data.users)) return null
  return result.data.users.map((user) => ({
    id: user.id,
    name: user.fullName || null,
    email: user.email || null,
    username: user.username || null,
  }))
}

function SelectedChip({ user, onRemove, disabled }: { user: SelectedUser; onRemove: () => void; disabled?: boolean }) {
  return (
    <li className="inline-flex max-w-full items-center rounded-md border border-admin-accent-border bg-admin-accent-soft pl-2 text-xs font-medium text-admin-accent">
      <span className="truncate">{displayName(user)}</span>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`Remove ${displayName(user)}`}
        className="focus-inset inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:text-admin-danger disabled:cursor-not-allowed max-sm:size-9"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  )
}

/** Finds learners by name, email or username and collects the chosen ones. */
export function AdminUserMultiSelectPicker({
  selectedUsers,
  onChange,
  singleSelect = false,
  placeholder = 'Search by name, email or username…',
  disabled,
  'aria-label': ariaLabel,
}: AdminUserMultiSelectPickerProps) {
  const listId = React.useId()
  const [query, setQuery] = React.useState('')
  const [isOpen, setIsOpen] = React.useState(false)
  const [activeIndex, setActiveIndex] = React.useState(0)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const isPressing = React.useRef(false)
  const { status, data, retry } = useRemoteSearch(query, searchUsers)

  const options = data ?? []
  const showList = isOpen && status !== 'idle'
  const active = showList && status === 'done' ? options[activeIndex] : undefined
  const optionId = (user: SelectedUser) => `${listId}-${user.id}`
  const isSelected = (user: SelectedUser) => selectedUsers.some((selected) => selected.id === user.id)
  const remove = (user: SelectedUser) => onChange(selectedUsers.filter((selected) => selected.id !== user.id))

  const choose = (user: SelectedUser) => {
    if (singleSelect) {
      onChange([user])
      setQuery('')
      setIsOpen(false)
    } else if (isSelected(user)) {
      remove(user)
    } else {
      onChange([...selectedUsers, user])
    }
  }

  // A press outside takes the focus before it becomes a click. Closing the list at that moment would
  // move the page under the pointer, and the click would miss its button. So close after the click.
  React.useEffect(() => {
    if (!showList) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const start = ({ target }: Event) => {
      isPressing.current = !rootRef.current?.contains(target as Node)
    }
    const finish = () => {
      if (!isPressing.current) return
      isPressing.current = false
      setIsOpen(false)
    }
    // A press that ends somewhere else never becomes a click.
    const giveUp = () => {
      if (isPressing.current) timer = setTimeout(finish, CLICK_WAIT_MS)
    }
    document.addEventListener('pointerdown', start, true)
    document.addEventListener('click', finish)
    document.addEventListener('pointerup', giveUp)
    document.addEventListener('pointercancel', giveUp)
    return () => {
      clearTimeout(timer)
      isPressing.current = false
      document.removeEventListener('pointerdown', start, true)
      document.removeEventListener('click', finish)
      document.removeEventListener('pointerup', giveUp)
      document.removeEventListener('pointercancel', giveUp)
    }
  }, [showList])

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!showList) return
    if (event.key === 'Escape') {
      // Marks the press as used, so it does not close the dialog around the picker as well.
      event.preventDefault()
      setIsOpen(false)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (active) choose(active)
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length > 0) {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = (activeIndex + step + options.length) % options.length
      setActiveIndex(next)
      document.getElementById(optionId(options[next]))?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  return (
    <div
      ref={rootRef}
      className="space-y-2"
      onBlur={(event) => {
        if (!isPressing.current && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false)
      }}
    >
      {selectedUsers.length > 0 && (
        <ul aria-label="Selected learners" className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
          {selectedUsers.map((user) => (
            <SelectedChip key={user.id} user={user} disabled={disabled} onRemove={() => remove(user)} />
          ))}
        </ul>
      )}

      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-admin-fg-subtle"
        />
        <AdminInput
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={active ? optionId(active) : undefined}
          autoComplete="off"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          className="pl-9 pr-10"
        />
        {status === 'loading' && (
          <Loader2
            aria-hidden="true"
            className="absolute right-3 top-1/2 -mt-2 size-4 animate-spin text-admin-accent"
          />
        )}
        {status !== 'loading' && query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="focus-inset absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center rounded-lg text-admin-fg-subtle transition-colors hover:text-admin-fg"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>

      {/* In the flow, not floating: this sits in dialogs, whose scrolling body would cut it off. */}
      {showList && (
        <div className="max-h-60 overflow-y-auto rounded-xl border border-admin-border bg-admin-surface p-1 text-xs shadow-card">
          <ul
            id={listId}
            role="listbox"
            aria-label="Matching learners"
            aria-multiselectable={!singleSelect || undefined}
            className={cn(status === 'loading' && 'opacity-60')}
          >
            {options.map((user, index) => (
              <li
                key={user.id}
                id={optionId(user)}
                role="option"
                aria-selected={isSelected(user)}
                // Keeps focus in the field, so typing can go on after a click.
                onPointerDown={(event) => event.preventDefault()}
                onPointerMove={() => setActiveIndex(index)}
                onClick={() => choose(user)}
                className={cn(
                  'flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5',
                  index === activeIndex && 'bg-admin-surface-raised'
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-admin-fg">
                    {user.name || 'Unnamed learner'}
                  </span>
                  <span className="block truncate text-admin-fg-muted">
                    {[user.email, user.username && `@${user.username}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {isSelected(user) && <Check aria-hidden="true" className="size-4 shrink-0 text-admin-accent" />}
              </li>
            ))}
          </ul>

          <div role="status" className="px-2.5 text-admin-fg-muted">
            {status === 'loading' && options.length === 0 && <p className="py-2.5">Searching…</p>}
            {status === 'done' && options.length === 0 && (
              <p className="py-2.5 [overflow-wrap:anywhere]">No learners match “{query.trim()}”.</p>
            )}
            {status === 'failed' && (
              <p className="flex items-center justify-between gap-2 py-1 text-admin-danger">
                Search failed. Check your connection.
                <button
                  type="button"
                  onClick={retry}
                  className="focus-inset h-8 shrink-0 cursor-pointer rounded-md px-2 font-semibold underline underline-offset-2"
                >
                  Try again
                </button>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
