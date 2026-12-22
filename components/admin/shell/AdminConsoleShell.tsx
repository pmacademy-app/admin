'use client'

import React, { useEffect, useRef } from 'react'
import { AdminSidebar } from '@/components/admin/shell/AdminSidebar'
import { AdminHeader } from '@/components/admin/shell/AdminHeader'
import { AdminMobileNav } from '@/components/admin/shell/AdminMobileNav'
import { AdminPullToRefresh } from '@/components/admin/shell/AdminPullToRefresh'
import { AdminShellProvider } from '@/components/admin/shell/admin-shell-context'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminAttentionItem, AdminSystemStatus } from '@/lib/admin/types'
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
  /** Overall platform status (header chip). */
  systemStatus?: AdminSystemStatus
  /** Nav hrefs to leave out, for features this database is not set up for. */
  hiddenNav?: string[]
}

export function AdminConsoleShell({
  children,
  user,
  badges = {},
  attentionItems = [],
  systemStatus = 'unknown',
  hiddenNav = [],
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
          <AdminSidebar user={user} attention={badges} hiddenNav={hiddenNav} />
          <div className="flex-1 flex flex-col min-w-0">
            <AdminHeader user={user} attentionItems={attentionItems} systemStatus={systemStatus} />
            {/* Bottom padding on phones keeps the last row clear of the tab bar. */}
            <main className="flex-1 px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 md:p-8 max-w-7xl w-full mx-auto space-y-6 sm:space-y-8 overflow-x-hidden">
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