'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard,
  Users,
  MessagesSquare,
  ShieldAlert,
  Grip,
  LogOut,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { formatNumber } from '@/lib/admin/format'
import { isAdminNavItemActive, visibleNav } from '@/lib/admin/navigation'
import type { AdminConsoleUser } from '@/components/admin/shell/AdminConsoleShell'
import { useSignOut } from '@/components/admin/shell/use-sign-out'

/** The four places an admin goes most from a phone. Everything else lives under More. */
const TABS: Array<{ name: string; href: string; icon: LucideIcon }> = [
  { name: 'Home', href: '/admin', icon: LayoutDashboard },
  { name: 'Users', href: '/admin/users', icon: Users },
  { name: 'Inbox', href: '/admin/communications', icon: MessagesSquare },
  { name: 'Review', href: '/admin/moderation', icon: ShieldAlert },
]

const tabClass = (isActive: boolean) =>
  cn(
    'focus-inset relative flex h-16 w-full flex-col items-center justify-center gap-1 rounded-lg p-0 text-xs font-semibold transition-colors',
    isActive ? 'text-admin-accent' : 'text-admin-fg-muted active:text-admin-fg'
  )

function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <span
      className={cn(
        'absolute min-w-4.5 rounded-full bg-admin-warning px-1 text-center text-xs font-bold leading-4.5 tabular-nums text-white',
        className
      )}
    >
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{formatNumber(count)} waiting</span>
    </span>
  )
}

function TabIcon({ icon: Icon, isActive, count }: { icon: LucideIcon; isActive: boolean; count: number }) {
  return (
    <span
      className={cn(
        'relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
        isActive && 'bg-admin-accent-soft'
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
      {/* Starts right of the icon's middle, so "99+" does not cover it. */}
      <CountBadge count={count} className="-top-1 left-[calc(50%+0.375rem)] ring-2 ring-admin-surface" />
    </span>
  )
}

export interface AdminMobileNavProps {
  user?: AdminConsoleUser
  /** How many things wait behind each nav href. */
  attention?: Record<string, number>
  /** Nav hrefs to leave out. */
  hiddenNav?: string[]
}

/**
 * Phone navigation (below md): a bottom tab bar like a native app, plus a "More"
 * sheet that holds every other section, the signed-in admin and sign out.
 */
export function AdminMobileNav({ user, attention = {}, hiddenNav = [] }: AdminMobileNavProps) {
  const pathname = usePathname()
  const { signOut, signingOut } = useSignOut()
  const [moreOpen, setMoreOpen] = useState(false)

  const isActive = (item: { href: string }) => isAdminNavItemActive(item, pathname)
  const groups = visibleNav(hiddenNav)
  const isElsewhere = !TABS.some(isActive)
  const countUnderMore = groups
    .flatMap((group) => group.items)
    .filter((item) => !TABS.some((tab) => tab.href === item.href))
    .reduce((sum, item) => sum + (attention[item.href] ?? 0), 0)
  const displayName = user?.name || user?.email.split('@')[0] || 'Admin'

  return (
    <>
      <nav
        aria-label="Admin sections"
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-admin-border bg-admin-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <ul className="grid grid-cols-5">
          {TABS.map((tab) => (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={isActive(tab) ? 'page' : undefined}
                className={tabClass(isActive(tab))}
              >
                <TabIcon icon={tab.icon} isActive={isActive(tab)} count={attention[tab.href] ?? 0} />
                {tab.name}
              </Link>
            </li>
          ))}
          <li>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              className={cn(tabClass(isElsewhere || moreOpen), 'hover:bg-transparent aria-expanded:bg-transparent')}
            >
              <TabIcon icon={Grip} isActive={isElsewhere || moreOpen} count={countUnderMore} />
              More
            </Button>
          </li>
        </ul>
      </nav>

      <AdminModal
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="All sections"
        footer={
          user && (
            <div className="flex w-full items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-admin-accent-border bg-admin-accent-soft text-sm font-bold uppercase text-admin-accent"
              >
                {displayName.slice(0, 2)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{displayName}</p>
                <p className="truncate text-xs text-admin-fg-subtle">{user.email}</p>
              </div>
              <AdminButton icon={LogOut} busy={signingOut} onClick={signOut}>
                Sign out
              </AdminButton>
            </div>
          )
        }
      >
        {groups.map((group) => (
          <section key={group.label}>
            {/* Over a single entry a heading would only repeat it. */}
            <h3 className={group.items.length > 1 ? 'pb-2 text-xs font-medium text-admin-fg-subtle' : 'sr-only'}>
              {group.label}
            </h3>
            <ul className="grid grid-cols-3 gap-2">
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMoreOpen(false)}
                      aria-current={isActive(item) ? 'page' : undefined}
                      className={cn(
                        'relative flex h-20 flex-col items-center justify-center gap-2 rounded-xl border p-2 text-center text-xs font-semibold leading-tight transition-colors',
                        isActive(item)
                          ? 'border-admin-accent-border bg-admin-accent-soft text-admin-accent'
                          : 'border-admin-border bg-admin-surface text-admin-fg active:bg-admin-surface-raised'
                      )}
                    >
                      <Icon
                        aria-hidden="true"
                        className={cn('size-5', isActive(item) ? 'text-admin-accent' : 'text-admin-fg-muted')}
                      />
                      {item.name}
                      <CountBadge count={attention[item.href] ?? 0} className="right-1.5 top-1.5" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </AdminModal>
    </>
  )
}
