'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AdminAccountMenu } from '@/components/admin/shell/AdminAccountMenu'
import { AdminAttentionBell } from '@/components/admin/shell/AdminAttentionBell'
import type { AdminConsoleUser } from '@/components/admin/shell/AdminConsoleShell'
import { AdminQuickSearch } from '@/components/admin/shell/AdminQuickSearch'
import { ADMIN_TONES, type AdminTone } from '@/components/admin/ui/tones'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { getAdminBreadcrumb } from '@/lib/admin/navigation'
import type { AdminAttentionItem, AdminSystemStatus } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

interface AdminHeaderProps {
  user?: AdminConsoleUser
  /** Sources with something waiting, most urgent first (the bell list). */
  attentionItems?: AdminAttentionItem[]
  /** A count could not be read, so the bell list may be missing something. */
  attentionIncomplete?: boolean
  /** Overall platform status, from the same rules as the System page. */
  systemStatus?: AdminSystemStatus
}

const SYSTEM_STATUS: Record<AdminSystemStatus, { label: string; tone: AdminTone }> = {
  healthy: { label: 'All systems normal', tone: 'success' },
  degraded: { label: 'Needs a look', tone: 'warning' },
  down: { label: 'Database unreachable', tone: 'danger' },
  unknown: { label: 'Status unknown', tone: 'neutral' },
}

function Breadcrumb() {
  const { title, parent } = getAdminBreadcrumb(usePathname())
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center text-sm">
        {parent && (
          <li className="hidden shrink-0 text-admin-fg-subtle sm:block">
            {parent.href ? (
              <Link href={parent.href} className="rounded-sm transition-colors hover:text-admin-fg">
                {parent.name}
              </Link>
            ) : (
              parent.name
            )}
            <span aria-hidden="true" className="mx-2 text-admin-border-strong">
              /
            </span>
          </li>
        )}
        <li aria-current="page" className="truncate text-base font-semibold text-admin-fg md:text-sm">
          {title}
        </li>
      </ol>
    </nav>
  )
}

export function AdminHeader({ user, attentionItems = [], attentionIncomplete = false, systemStatus = 'unknown' }: AdminHeaderProps) {
  const status = SYSTEM_STATUS[systemStatus]

  return (
    <header className="no-print sticky top-0 z-30 box-content flex h-(--admin-header-height) items-center justify-between gap-3 border-b border-admin-border bg-admin-surface/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur sm:px-6 md:box-border md:bg-admin-surface md:pt-0">
      <div className="flex min-w-0 items-center gap-2">
        {/* Phones: the brand mark stands in for the sidebar, like an app bar. */}
        <Link href="/admin" aria-label="Prodily admin, go to the dashboard" className="-ml-1 flex size-10 shrink-0 items-center justify-center rounded-md md:hidden">
          <BrandLogo variant="mark" size="sm" />
        </Link>
        <Breadcrumb />
      </div>

      <div className="flex shrink-0 items-center gap-1 md:gap-2.5">
        <AdminQuickSearch />
        <AdminAttentionBell items={attentionItems} isIncomplete={attentionIncomplete} />

        {/* Platform status, linked to the page that explains it */}
        <Link
          href="/admin/system"
          className="hidden h-9 items-center gap-2 rounded-lg border border-admin-border bg-admin-surface px-3 text-xs font-semibold transition-colors hover:border-admin-border-strong lg:flex"
        >
          <span aria-hidden="true" className={cn('size-2 rounded-full', ADMIN_TONES[status.tone].dot)} />
          <span className={ADMIN_TONES[status.tone].text}>{status.label}</span>
        </Link>

        {user && <AdminAccountMenu user={user} />}
      </div>
    </header>
  )
}
