'use client'

import React from 'react'
import { LogOut } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { useSignOut } from '@/components/admin/shell/use-sign-out'

/**
 * Signs out the current (non-admin) account and lands on the admin login page.
 *
 * A plain link to /admin/login would loop: the proxy sends any signed-in non-admin
 * straight back here. Signing out first breaks that loop.
 */
export function AccessDeniedActions() {
  const { signOut, signingOut } = useSignOut()

  return (
    <AdminButton
      variant="primary"
      icon={LogOut}
      busy={signingOut}
      onClick={signOut}
      className="h-12 w-full rounded-xl text-base max-sm:h-12 sm:text-sm"
    >
      {signingOut ? 'Signing out…' : 'Sign in with another account'}
    </AdminButton>
  )
}
