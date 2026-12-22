'use client'

import * as React from 'react'
import Link from 'next/link'
import { Dialog } from '@base-ui/react/dialog'
import { Award, BookOpen, ChevronRight, Loader2, Mail, Search, User, type LucideIcon } from 'lucide-react'
import { useAdminShell } from '@/components/admin/shell/admin-shell-context'
import { AdminRetryButton } from '@/components/admin/ui/AdminRetryButton'
import { useRemoteSearch } from '@/components/admin/ui/use-remote-search'
import { humanizeKey } from '@/lib/admin/format'
import { apiGet } from '@/lib/api/client'
import type { AdminSearchResponse } from '@/lib/api/contracts/admin'
import { cn } from '@/lib/utils'

type Results = AdminSearchResponse['results']

const MIN_LENGTH = 2

const GROUPS: Array<{ key: keyof Results; label: string; icon: LucideIcon }> = [
  { key: 'users', label: 'Users', icon: User },
  { key: 'curriculum', label: 'Curriculum', icon: BookOpen },
  { key: 'certificates', label: 'Certificates', icon: Award },
  { key: 'communications', label: 'Messages', icon: Mail },
]

async function searchConsole(query: string, signal: AbortSignal): Promise<Results | null> {
  const result = await apiGet<AdminSearchResponse>(`/api/admin/search?q=${encodeURIComponent(query)}`, { signal })
  return result.ok && result.data.success ? result.data.results : null
}

function Message({ children }: { children: React.ReactNode }) {
  return <div className="space-y-3 px-4 py-10 text-center text-sm text-admin-fg-muted">{children}</div>
}

/** Mounted while the dialog is open, so each opening starts empty. */
function SearchPanel({
  inputRef,
  onClose,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>
  onClose: () => void
}) {
  const listId = React.useId()
  const [query, setQuery] = React.useState('')
  const [activeIndex, setActiveIndex] = React.useState(0)
  const { status, data, retry } = useRemoteSearch(query, searchConsole, { minLength: MIN_LENGTH, delayMs: 200 })

  const groups = GROUPS.map((group) => ({ ...group, items: data?.[group.key] ?? [] })).filter(
    (group) => group.items.length > 0
  )
  const items = groups.flatMap((group) => group.items)
  const optionId = (index: number) => `${listId}-${index}`
  const hasActive = status === 'done' && activeIndex < items.length

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      // Marks the press as used, so a drawer open behind the search stays open.
      event.preventDefault()
      onClose()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (hasActive) document.getElementById(optionId(activeIndex))?.click()
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length > 0) {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = (activeIndex + step + items.length) % items.length
      setActiveIndex(next)
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  return (
    <>
      <div className="flex items-center gap-3 border-b border-admin-border pl-4 pr-2">
        <Search aria-hidden="true" className="size-5 shrink-0 text-admin-fg-subtle" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Quick search"
          aria-autocomplete="list"
          aria-expanded={items.length > 0}
          aria-controls={items.length > 0 ? listId : undefined}
          aria-activedescendant={hasActive ? optionId(activeIndex) : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search users, lessons, certificates and messages"
          className="quick-search-field h-14 min-w-0 flex-1 bg-transparent text-sm text-admin-fg placeholder:text-admin-fg-subtle"
        />
        {status === 'loading' && (
          <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-admin-accent" />
        )}
        <Dialog.Close className="focus-inset h-10 shrink-0 cursor-pointer rounded-lg px-3 text-xs font-semibold text-admin-fg-muted transition-colors hover:bg-admin-surface-raised hover:text-admin-fg">
          Close
        </Dialog.Close>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items.length > 0 && (
          <div
            id={listId}
            role="listbox"
            aria-label="Search results"
            className={cn('space-y-3 p-2', status !== 'done' && 'opacity-60')}
          >
            {groups.map((group) => {
              const Icon = group.icon
              const labelId = `${listId}-${group.key}`
              return (
                <div key={group.key} role="group" aria-labelledby={labelId}>
                  <div
                    id={labelId}
                    className="flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-admin-fg-subtle"
                  >
                    <Icon aria-hidden="true" className="size-3.5" />
                    {group.label}
                  </div>
                  {group.items.map((item) => {
                    const index = items.indexOf(item)
                    return (
                      <Link
                        key={item.id}
                        id={optionId(index)}
                        href={item.href}
                        role="option"
                        aria-selected={hasActive && index === activeIndex}
                        tabIndex={-1}
                        onClick={onClose}
                        onPointerMove={() => setActiveIndex(index)}
                        className={cn(
                          'flex min-h-12 items-center gap-3 rounded-lg px-2 py-2 text-xs',
                          index === activeIndex && 'bg-admin-surface-raised'
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-admin-fg">{item.title}</span>
                          <span className="block truncate text-admin-fg-muted">{item.subtitle}</span>
                        </span>
                        {item.badge && (
                          <span className="shrink-0 rounded-sm bg-admin-neutral-soft px-1.5 py-0.5 font-medium text-admin-fg-muted">
                            {humanizeKey(item.badge)}
                          </span>
                        )}
                        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-admin-fg-subtle" />
                      </Link>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}

        <div role="status">
          {status === 'idle' && <Message>Type at least {MIN_LENGTH} characters.</Message>}
          {status === 'loading' && items.length === 0 && <Message>Searching…</Message>}
          {status === 'done' && items.length === 0 && (
            <Message>
              <p className="[overflow-wrap:anywhere]">Nothing matches “{query.trim()}”.</p>
            </Message>
          )}
          {status === 'failed' && (
            <Message>
              <p className="font-semibold text-admin-danger">The search did not work. Check your connection and try again.</p>
              <AdminRetryButton onRetry={retry} />
            </Message>
          )}
        </div>
      </div>
    </>
  )
}

const noSubscription = () => () => {}
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform)

/** The search button in the header, its Ctrl+K shortcut and the dialog both open. */
export function AdminQuickSearch() {
  const shellRef = useAdminShell()
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [open, setOpen] = React.useState(false)
  const shortcut = React.useSyncExternalStore(noSubscription, isApple, () => false) ? '⌘K' : 'Ctrl K'

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((wasOpen) => !wasOpen)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Quick search"
        aria-keyshortcuts="Control+K Meta+K"
        className="inline-flex size-10 cursor-pointer items-center justify-center gap-2 rounded-lg border-admin-border text-xs font-medium text-admin-fg-muted transition-colors hover:border-admin-border-strong hover:text-admin-fg md:h-9 md:w-auto md:border md:bg-admin-surface md:px-3"
      >
        <Search aria-hidden="true" className="size-5 md:size-4" />
        <span className="hidden md:inline">Quick search…</span>
        <kbd className="hidden rounded-xs border border-admin-border bg-admin-surface-raised px-1.5 font-sans text-xs text-admin-fg-subtle md:inline">
          {shortcut}
        </kbd>
      </Dialog.Trigger>

      {/* No open or close animation: this is used all day, mostly from the keyboard. */}
      <Dialog.Portal container={shellRef ?? undefined}>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-admin-fg/45" />
        <Dialog.Popup
          initialFocus={inputRef}
          className="fixed inset-x-3 top-3 z-50 mx-auto flex max-h-[min(36rem,calc(100dvh-1.5rem))] max-w-2xl flex-col overflow-hidden rounded-2xl bg-admin-surface text-admin-fg shadow-overlay sm:top-[12vh] sm:max-h-[min(36rem,76vh)]"
        >
          <Dialog.Title className="sr-only">Quick search</Dialog.Title>
          <SearchPanel inputRef={inputRef} onClose={() => setOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
