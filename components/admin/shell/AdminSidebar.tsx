'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BrandLogo, BrandMarkProdily } from '@/components/brand/BrandLogo'
import type { AdminConsoleUser } from '@/components/admin/shell/AdminConsoleShell'
import { saveSidebarState, type SidebarState } from '@/components/admin/shell/sidebar-state'
import { useSignOut } from '@/components/admin/shell/use-sign-out'
import { formatNumber } from '@/lib/admin/format'
import { isAdminNavItemActive, visibleNav, type AdminNavItem } from '@/lib/admin/navigation'

/** Desktop and tablet sidebar (md and up). Phones use AdminMobileNav instead. */
export interface AdminSidebarProps {
  user?: AdminConsoleUser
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
        'group relative flex h-10 items-center gap-3 rounded-lg border px-3 text-xs font-medium transition-colors',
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
              ? 'absolute right-2 top-2 size-2 rounded-full bg-admin-danger'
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

export function AdminSidebar({
  user,
  attention = {},
  hiddenNav = [],
  initialState = { collapsed: false, closedGroups: [] },
}: AdminSidebarProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { signOut, signingOut } = useSignOut()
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

  const isActive = (item: AdminNavItem) => isAdminNavItemActive(item, pathname, searchParams)
  const displayName = user?.name || user?.email.split('@')[0] || 'Admin'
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

      <nav aria-label="Admin sections" className="flex-1 space-y-4 overflow-y-auto p-3">
        {visibleNav(hiddenNav).map((group) => {
          const closed = !collapsed && closedGroups.includes(group.label)
          // A folded group keeps the page being shown, so where you are is never hidden.
          const items = closed ? group.items.filter(isActive) : group.items
          const listId = `admin-nav-${group.label.toLowerCase()}`
          return (
            <div key={group.label}>
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.label)}
                  aria-expanded={!closed}
                  aria-controls={listId}
                  className="flex h-7 w-full cursor-pointer items-center justify-between rounded-md px-2 text-xs font-medium text-admin-fg-subtle transition-colors hover:text-admin-fg"
                >
                  {group.label}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('size-3 transition-transform duration-150', closed && '-rotate-90')}
                  />
                </button>
              )}
              <ul id={listId} aria-label={group.label} className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.href}>
                    <SidebarLink
                      item={item}
                      isActive={isActive(item)}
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

      <div className="shrink-0 space-y-1 border-t border-admin-border p-3">
        <button
          type="button"
          onClick={() => update({ collapsed: !collapsed, closedGroups })}
          title={collapsed ? 'Expand sidebar' : undefined}
          className={cn(
            'flex h-9 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-xs font-medium text-admin-fg-subtle transition-colors hover:bg-admin-surface-raised hover:text-admin-fg',
            collapsed && 'justify-center px-0'
          )}
        >
          <ToggleIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className={collapsed ? 'sr-only' : undefined}>
            {collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          </span>
        </button>

        {user && (
          <div className={cn('flex items-center gap-2.5', !collapsed && 'pl-2')}>
            {!collapsed && (
              <>
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full border border-admin-accent-border bg-admin-accent-soft text-xs font-bold uppercase text-admin-accent"
                >
                  {displayName.slice(0, 2)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-admin-fg">{displayName}</p>
                  <p className="truncate text-xs text-admin-fg-subtle">{user.email}</p>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={signOut}
              aria-disabled={signingOut || undefined}
              aria-label="Sign out"
              title="Sign out"
              className={cn(
                'flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-admin-fg-subtle transition-colors hover:bg-admin-danger-soft hover:text-admin-danger',
                collapsed ? 'w-full' : 'w-9'
              )}
            >
              <LogOut aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}
