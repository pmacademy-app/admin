'use client'

import React, { useEffect, useRef } from 'react'
import { AdminSidebar } from '@/components/admin/shell/AdminSidebar'
import { AdminHeader } from '@/components/admin/shell/AdminHeader'
import { AdminMobileNav } from '@/components/admin/shell/AdminMobileNav'
import { AdminPullToRefresh } from '@/components/admin/shell/AdminPullToRefresh'
import { AdminShellProvider } from '@/components/admin/shell/admin-shell-context'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminAttentionItem, AdminSystemStatus } from '@/lib/admin/types'
import type { SidebarState } from '@/components/admin/shell/sidebar-state'
import { installClientErrorListeners } from '@/lib/monitoring/client-error-listeners'

export interface AdminConsoleUser {
  name: string | null
  email: string
}

interface AdminConsoleShellProps {
  children: React.ReactNode
  user?: AdminConsoleUser
  /** Badge counts keyed by nav href (sidebar and tab bar). */
  badges?: Record<string, number>
  /** Sources with something waiting, most urgent first (the bell list). */
  attentionItems?: AdminAttentionItem[]
  /** A count could not be read, so the bell list may be missing something. */
  attentionIncomplete?: boolean
  /** Overall platform status (header chip). */
  systemStatus?: AdminSystemStatus
  /** Nav hrefs to leave out, for features this database is not set up for. */
  hiddenNav?: string[]
  /** How this admin left the sidebar. */
  sidebar?: SidebarState
}

export function AdminConsoleShell({
  children,
  user,
  badges = {},
  attentionItems = [],
  attentionIncomplete = false,
  systemStatus = 'unknown',
  hiddenNav = [],
  sidebar,
}: AdminConsoleShellProps) {
  const shellRef = useRef<HTMLDivElement>(null)

  // Global `error` / `unhandledrejection` reporting for every console page. The shell
  // mounts once per console visit; the installer is idempotent, so React's
  // development double effect still leaves exactly one pair of listeners.
  useEffect(() => installClientErrorListeners(), [])

  return (
    <AdminShellProvider shellRef={shellRef}>
      <AdminToastProvider>
        <div
          ref={shellRef}
          className="admin-console min-h-screen bg-admin-bg text-admin-fg flex font-sans antialiased selection:bg-admin-accent/30 selection:text-admin-accent"
        >
          <a
            href="#admin-main"
            className="sr-only z-60 rounded-lg bg-admin-accent px-4 py-2 text-sm font-semibold text-admin-accent-fg focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
          >
            Skip to content
          </a>
          <AdminSidebar attention={badges} hiddenNav={hiddenNav} initialState={sidebar} />
          <div className="flex-1 flex flex-col min-w-0">
            <AdminHeader user={user} attentionItems={attentionItems} attentionIncomplete={attentionIncomplete} systemStatus={systemStatus} />
            {/* Bottom padding on phones keeps the last row clear of the tab bar. */}
            <main
              id="admin-main"
              tabIndex={-1}
              // Clip, not hidden: hidden makes this a scroll box and stops sticky table headers.
              className="mx-auto w-full max-w-7xl flex-1 space-y-6 overflow-x-clip px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:space-y-8 sm:px-6 sm:pt-6 md:p-8"
            >
              {children}
            </main>
            <AdminMobileNav user={user} attention={badges} hiddenNav={hiddenNav} />
            <AdminPullToRefresh />
          </div>
        </div>
      </AdminToastProvider>
    </AdminShellProvider>
  )
}
