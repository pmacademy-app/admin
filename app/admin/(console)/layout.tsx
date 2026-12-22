import React from 'react'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { createAuthenticatedServerClient, createServiceRoleClient } from '@/lib/supabase'
import { isAdminUser } from '@/lib/admin/authorization'
import { getServerUser } from '@/lib/auth'
import { AdminConsoleService } from '@/lib/admin/service'
import { AdminConsoleShell } from '@/components/admin/shell/AdminConsoleShell'

export const metadata = {
  title: 'Admin Console',
  description: 'Operational control center for Prodily administrators.',
  robots: {
    index: false,
    follow: false,
  },
}

/**
 * Server-side authorization guard for every Admin Console page.
 *
 * Runs in addition to the middleware RBAC check (defense in depth). Reads the
 * active session and verifies authorization against the `users.is_admin`
 * database flag (the only source of admin status) before rendering the
 * console shell.
 */
export default async function AdminConsoleLayout({ children }: { children: React.ReactNode }) {
  const user = await getServerUser()
  if (!user) {
    redirect('/admin/login')
  }

  const cookieStore = await cookies()
  const accessToken = cookieStore.get('sb-access-token')?.value
  const supabase = accessToken ? createAuthenticatedServerClient(accessToken) : createServiceRoleClient()

  const authorized = await isAdminUser(supabase, user.id)
  if (!authorized) {
    redirect('/admin/access-denied')
  }

  const adminUser = {
    name: String(user.user_metadata?.full_name || user.user_metadata?.name || '') || null,
    email: user.email || '',
  }

  // Never throws: when a count cannot be read the shell shows what it has and says so.
  const shell = await AdminConsoleService.getConsoleShellContext()

  return (
    <AdminConsoleShell
      user={adminUser}
      badges={shell.badges}
      attentionItems={shell.attentionItems}
      systemStatus={shell.systemStatus}
      hiddenNav={shell.buildersAvailable ? [] : ['/admin/builders']}
    >
      {children}
    </AdminConsoleShell>
  )
}
