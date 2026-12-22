'use client'

import * as React from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { formatNumber } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

export interface AdminTabItem<Id extends string = string> {
  id: Id
  label: string
  /** An element, not a component, so server pages can pass it: `<Mail />`. */
  icon?: React.ReactElement
  /** Shown as a badge when above zero. */
  count?: number | null
  /** Puts a dot on the tab. The text is what a screen reader hears, e.g. "Unsaved changes". */
  marker?: string
}

export interface AdminLinkTab<Id extends string = string> extends AdminTabItem<Id> {
  href: string
}

const stripClass = 'no-scrollbar scroll-edges flex gap-1 overflow-x-auto'

const tabClass = (isActive: boolean) =>
  cn(
    'focus-inset relative inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-t-md border-b-2 px-3 text-xs font-semibold transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
    isActive
      ? 'border-admin-accent text-admin-accent'
      : 'border-transparent text-admin-fg-muted hover:text-admin-fg'
  )

function TabContent({ tab, isActive }: { tab: AdminTabItem; isActive: boolean }) {
  return (
    <>
      {tab.icon && <span aria-hidden="true">{tab.icon}</span>}
      {tab.label}
      {tab.count ? (
        <span
          className={cn(
            'min-w-5 rounded-full px-1.5 text-center leading-5 tabular-nums',
            isActive ? 'bg-admin-accent-soft text-admin-accent' : 'bg-admin-neutral-soft text-admin-fg-muted'
          )}
        >
          {formatNumber(tab.count)}
        </span>
      ) : null}
      {tab.marker && (
        <span className="size-2 rounded-full bg-admin-warning">
          <span className="sr-only">{tab.marker}</span>
        </span>
      )}
    </>
  )
}

/**
 * Keeps the active tab in view and marks which ends of the strip have more to show. Only the
 * strip is scrolled: `scrollIntoView` would also move the page.
 */
function useTabStrip(active: string) {
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const strip = ref.current
    if (!strip) return
    const markEdges = () => {
      const hidden = strip.scrollWidth - strip.clientWidth
      strip.toggleAttribute('data-more-start', strip.scrollLeft > 1)
      strip.toggleAttribute('data-more-end', strip.scrollLeft < hidden - 1)
    }
    markEdges()
    strip.addEventListener('scroll', markEdges, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(markEdges)
    observer?.observe(strip)
    return () => {
      strip.removeEventListener('scroll', markEdges)
      observer?.disconnect()
    }
  }, [])

  React.useEffect(() => {
    const strip = ref.current
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"]')
    if (!strip || !tab) return
    const offset = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left
    strip.scrollLeft += offset - (strip.clientWidth - tab.clientWidth) / 2
  }, [active])

  return ref
}

/**
 * Tabs that are pages: each one has its own address, so Back works and a tab can be shared.
 * These are links, not ARIA tabs, because choosing one loads a new view from the server.
 */
export function AdminLinkTabs<Id extends string>({
  label,
  tabs,
  active,
  className,
}: {
  /** Names the group for screen readers, e.g. "Communications sections". */
  label: string
  tabs: ReadonlyArray<AdminLinkTab<Id>>
  active: Id
  className?: string
}) {
  const router = useRouter()
  const [, startTransition] = React.useTransition()
  // The server answers a moment later; the chosen tab lights up at once.
  const [shown, setShown] = React.useOptimistic(active)
  const stripRef = useTabStrip(shown)

  return (
    <nav aria-label={label} className={cn('border-b border-admin-border', className)}>
      <div ref={stripRef} className={cn(stripClass, '-mb-px')}>
        {tabs.map((tab) => {
          const isActive = tab.id === shown
          return (
            <Link
              key={tab.id}
              href={tab.href}
              scroll={false}
              aria-current={isActive ? 'page' : undefined}
              onNavigate={(event) => {
                event.preventDefault()
                startTransition(() => {
                  setShown(tab.id)
                  router.push(tab.href, { scroll: false })
                })
              }}
              className={tabClass(isActive)}
            >
              <TabContent tab={tab} isActive={isActive} />
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

const tabId = (idBase: string, id: string) => `${idBase}-tab-${id}`
const panelId = (idBase: string, id: string) => `${idBase}-panel-${id}`

/**
 * Tabs that switch what is on screen without leaving the page. Arrow keys, Home and End move
 * between them. Wrap the content in `AdminTabPanel` with the same `idBase`.
 */
export function AdminTabs<Id extends string>({
  label,
  tabs,
  active,
  onChange,
  idBase,
  activation = 'auto',
  className,
}: {
  label: string
  tabs: ReadonlyArray<AdminTabItem<Id>>
  active: Id
  onChange: (id: Id) => void
  /** Ties tabs to their panels. Unique on the page, e.g. "user-detail". */
  idBase: string
  /** Use `manual` when a tab is slow to load: arrows then only move focus, Enter opens. */
  activation?: 'auto' | 'manual'
  className?: string
}) {
  const stripRef = useTabStrip(active)

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(stripRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])
    const current = buttons.indexOf(event.target as HTMLElement)
    if (current === -1) return
    const target = {
      ArrowRight: (current + 1) % buttons.length,
      ArrowLeft: (current - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    buttons[target].focus()
    if (activation === 'auto') onChange(tabs[target].id)
  }

  return (
    <div className={cn('border-b border-admin-border', className)}>
      <div
        ref={stripRef}
        role="tablist"
        aria-label={label}
        onKeyDown={handleKeyDown}
        className={cn(stripClass, '-mb-px')}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === active
          return (
            <ButtonPrimitive
              key={tab.id}
              role="tab"
              id={tabId(idBase, tab.id)}
              aria-selected={isActive}
              // Only the open panel is on the page, so only its tab can point at one.
              aria-controls={isActive ? panelId(idBase, tab.id) : undefined}
              tabIndex={isActive ? 0 : -1}
              onClick={() => onChange(tab.id)}
              className={tabClass(isActive)}
            >
              <TabContent tab={tab} isActive={isActive} />
            </ButtonPrimitive>
          )
        })}
      </div>
    </div>
  )
}

/** The content of the open tab. Render it for the active tab only. */
export function AdminTabPanel({
  idBase,
  id,
  className,
  children,
}: {
  idBase: string
  id: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div role="tabpanel" id={panelId(idBase, id)} aria-labelledby={tabId(idBase, id)} className={className}>
      {children}
    </div>
  )
}
