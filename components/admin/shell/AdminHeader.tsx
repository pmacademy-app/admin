'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { LogOut } from 'lucide-react'
import { AdminAttentionBell } from '@/components/admin/shell/AdminAttentionBell'
import type { AdminConsoleUser } from '@/components/admin/shell/AdminConsoleShell'
import { AdminQuickSearch } from '@/components/admin/shell/AdminQuickSearch'
import { useSignOut } from '@/components/admin/shell/use-sign-out'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { ADMIN_TONES, type AdminTone } from '@/components/admin/ui/tones'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { getAdminBreadcrumb } from '@/lib/admin/navigation'
import type { AdminAttentionItem, AdminSystemStatus } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

interface AdminHeaderProps {
  user?: AdminConsoleUser
  /** Sources with something waiting, most urgent first (the bell list). */
  attentionItems?: AdminAttentionItem[]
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
  const { title, parent } = getAdminBreadcrumb(usePathname(), useSearchParams())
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

export function AdminHeader({ user, attentionItems = [], systemStatus = 'unknown' }: AdminHeaderProps) {
  const { signOut, signingOut } = useSignOut()
  const displayName = user?.name || user?.email.split('@')[0] || 'Admin'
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
        <AdminAttentionBell items={attentionItems} />

        {/* Platform status, linked to the page that explains it */}
        <Link
          href="/admin/system"
          className="hidden h-9 items-center gap-2 rounded-lg border border-admin-border bg-admin-surface px-3 text-xs font-semibold transition-colors hover:border-admin-border-strong lg:flex"
        >
          <span aria-hidden="true" className={cn('size-2 rounded-full', ADMIN_TONES[status.tone].dot)} />
          <span className={ADMIN_TONES[status.tone].text}>{status.label}</span>
        </Link>

        {user && (
          <div
            title={user.email}
            className="hidden h-9 items-center gap-2 rounded-lg border border-admin-border bg-admin-surface pl-1.5 pr-3 xl:flex"
          >
            <span
              aria-hidden="true"
              className="flex size-6 items-center justify-center rounded-full bg-admin-accent-soft text-xs font-bold uppercase text-admin-accent"
            >
              {displayName.slice(0, 2)}
            </span>
            <span className="max-w-[120px] truncate text-xs font-semibold text-admin-fg">{displayName}</span>
          </div>
        )}

        <AdminButton
          icon={LogOut}
          busy={signingOut}
          onClick={signOut}
          className="hidden px-3 text-xs text-admin-danger hover:bg-admin-danger-soft md:inline-flex"
        >
          Sign out
        </AdminButton>
      </div>
    </header>
  )
}
