'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BrandLogo, BrandMarkProdily } from '@/components/brand/BrandLogo'
import { saveSidebarState, type SidebarState } from '@/components/admin/shell/sidebar-state'
import { useScrollEdges } from '@/components/admin/ui/use-scroll-edges'
import { formatNumber } from '@/lib/admin/format'
import { isAdminNavItemActive, visibleNav, type AdminNavItem } from '@/lib/admin/navigation'

/** Desktop and tablet sidebar (md and up). Phones use AdminMobileNav instead. */
export interface AdminSidebarProps {
  /** How many things wait behind each nav href. */
  attention?: Record<string, number>
  /** Nav hrefs to leave out. */
  hiddenNav?: string[]
  initialState?: SidebarState
}

function SidebarLink({
  item,
  isActive,
  count,
  collapsed,
}: {
  item: AdminNavItem
  isActive: boolean
  count: number
  collapsed: boolean
}) {
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      title={collapsed ? item.name : undefined}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'group relative flex h-(--admin-nav-row) items-center gap-3 rounded-lg border px-3 text-xs font-medium transition-colors',
        collapsed && 'justify-center px-0',
        isActive
          ? 'border-admin-accent-border bg-admin-accent-soft font-semibold text-admin-accent'
          : 'border-transparent text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg'
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          'size-4 shrink-0',
          isActive ? 'text-admin-accent' : 'text-admin-fg-subtle group-hover:text-admin-fg'
        )}
      />
      <span className={collapsed ? 'sr-only' : 'truncate'}>{item.name}</span>
      {count > 0 && (
        <span
          className={
            collapsed
              ? 'absolute right-2 top-1.5 size-2 rounded-full bg-admin-warning'
              : 'ml-auto rounded-sm bg-admin-warning-soft px-1.5 py-0.5 text-xs font-bold tabular-nums text-admin-warning'
          }
        >
          <span className={collapsed ? 'sr-only' : undefined}>{formatNumber(count)}</span>
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
  )
}

/** Room kept between the current page and the end of the list, so the fade never covers it. */
const EDGE_PX = 40

/** Shows the current page in the list, by moving no more than needed and never the page itself. */
function useCurrentInView(currentHref: string | undefined, collapsed: boolean) {
  const ref = useRef<HTMLElement>(null)
  useScrollEdges(ref, 'y')

  useEffect(() => {
    const nav = ref.current
    const link = nav?.querySelector('[aria-current="page"]')
    if (!nav || !link) return
    const frame = nav.getBoundingClientRect()
    const row = link.getBoundingClientRect()
    const above = row.top - EDGE_PX - frame.top
    const below = row.bottom + EDGE_PX - frame.bottom
    if (above < 0) nav.scrollTop += above
    else if (below > 0) nav.scrollTop += below
  }, [currentHref, collapsed])

  return ref
}

export function AdminSidebar({
  attention = {},
  hiddenNav = [],
  initialState = { collapsed: false, closedGroups: [] },
}: AdminSidebarProps) {
  const pathname = usePathname()
  const [state, setState] = useState(initialState)
  const { collapsed, closedGroups } = state

  const update = (next: SidebarState) => {
    setState(next)
    saveSidebarState(next)
  }
  const toggleGroup = (label: string) =>
    update({
      collapsed,
      closedGroups: closedGroups.includes(label)
        ? closedGroups.filter((closed) => closed !== label)
        : [...closedGroups, label],
    })

  const isActive = (item: AdminNavItem) => isAdminNavItemActive(item, pathname)
  const groups = visibleNav(hiddenNav)
  const currentHref = groups.flatMap((group) => group.items).find(isActive)?.href
  const navRef = useCurrentInView(currentHref, collapsed)
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return (
    <aside
      className={cn(
        'no-print sticky top-0 z-30 hidden h-dvh shrink-0 flex-col border-r border-admin-border bg-admin-surface md:flex',
        collapsed ? 'w-[68px]' : 'w-64'
      )}
    >
      <div
        className={cn(
          'flex h-16 shrink-0 items-center border-b border-admin-border px-4',
          collapsed && 'justify-center px-2'
        )}
      >
        <Link href="/admin" aria-label="Prodily admin, go to the dashboard" className="rounded-md">
          {collapsed ? (
            <BrandLogo variant="mark" size="sm" />
          ) : (
            <BrandMarkProdily size="sm" badgeText="Admin" onDark={false} />
          )}
        </Link>
      </div>

      <nav
        ref={navRef}
        aria-label="Admin sections"
        className="scroll-edges scroll-edges-y flex-1 space-y-(--admin-nav-gap) overflow-y-auto px-3 py-1.5"
      >
        {groups.map((group) => {
          // A heading over one entry says nothing the entry does not, so there is nothing to fold.
          const hasHeading = !collapsed && group.items.length > 1
          const closed = hasHeading && closedGroups.includes(group.label)
          // A folded group keeps the page being shown, so where you are is never hidden.
          const items = closed ? group.items.filter(isActive) : group.items
          const listId = `admin-nav-${group.label.toLowerCase()}`
          return (
            <div key={group.label}>
              {hasHeading && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.label)}
                  aria-expanded={!closed}
                  aria-controls={listId}
                  className="flex h-(--admin-nav-heading) w-full cursor-pointer items-center justify-between rounded-md px-2 text-xs font-medium text-admin-fg-subtle transition-colors hover:text-admin-fg"
                >
                  {group.label}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('size-3 transition-transform duration-150', closed && '-rotate-90')}
                  />
                </button>
              )}
              <ul id={listId} aria-label={group.label}>
                {items.map((item) => (
                  <li key={item.href}>
                    <SidebarLink
                      item={item}
                      isActive={item.href === currentHref}
                      count={attention[item.href] ?? 0}
                      collapsed={collapsed}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>

      <div className="shrink-0 border-t border-admin-border px-3 py-1.5">
        <button
          type="button"
          onClick={() => update({ collapsed: !collapsed, closedGroups })}
          title={collapsed ? 'Expand sidebar' : undefined}
          className={cn(
            'flex h-(--admin-nav-row) w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-xs font-medium text-admin-fg-subtle transition-colors hover:bg-admin-surface-raised hover:text-admin-fg',
            collapsed && 'justify-center px-0'
          )}
        >
          <ToggleIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className={collapsed ? 'sr-only' : undefined}>
            {collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          </span>
        </button>
      </div>
    </aside>
  )
}
