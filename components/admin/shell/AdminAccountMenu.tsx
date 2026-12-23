'use client'

import * as React from 'react'
import { Menu } from '@base-ui/react/menu'
import { ChevronDown, Loader2, LogOut } from 'lucide-react'
import type { AdminConsoleUser } from '@/components/admin/shell/AdminConsoleShell'
import { useAdminShell } from '@/components/admin/shell/admin-shell-context'
import { useSignOut } from '@/components/admin/shell/use-sign-out'

/** Who is signed in, and the way out. From md up; phones have the same under More. */
export function AdminAccountMenu({ user }: { user: AdminConsoleUser }) {
  const shellRef = useAdminShell()
  const { signOut, signingOut } = useSignOut()
  const displayName = user.name || user.email.split('@')[0]
  const ItemIcon = signingOut ? Loader2 : LogOut

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={`Account: ${displayName}`}
        className="hidden h-9 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-admin-fg-muted transition-colors hover:bg-admin-surface-raised hover:text-admin-fg data-popup-open:bg-admin-surface-raised data-popup-open:text-admin-fg md:flex"
      >
        <span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-full bg-admin-accent-soft text-xs font-bold uppercase text-admin-accent"
        >
          {displayName.slice(0, 2)}
        </span>
        <span className="hidden max-w-32 truncate text-xs font-semibold xl:block">{displayName}</span>
        <ChevronDown aria-hidden="true" className="size-3.5" />
      </Menu.Trigger>

      <Menu.Portal container={shellRef ?? undefined}>
        <Menu.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="z-50">
          <Menu.Popup className="w-64 origin-(--transform-origin) rounded-2xl border border-admin-border bg-admin-surface p-2 text-sm text-admin-fg shadow-popover outline-none transition-[scale,opacity] duration-150 ease-out data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100">
            <Menu.Group>
              <Menu.GroupLabel className="border-b border-admin-border px-2 pb-3 pt-1.5">
                <span className="block truncate font-semibold">{displayName}</span>
                <span className="block truncate text-xs text-admin-fg-muted">{user.email}</span>
                <span className="mt-1 block text-xs text-admin-fg-muted">Administrator</span>
              </Menu.GroupLabel>
              <Menu.Item
                onClick={signOut}
                closeOnClick={false}
                className="mt-2 flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2 outline-none data-highlighted:bg-admin-surface-raised"
              >
                <ItemIcon aria-hidden="true" className={signingOut ? 'size-4 animate-spin' : 'size-4 text-admin-fg-subtle'} />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </Menu.Item>
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
