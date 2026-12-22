import React from 'react'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { createAuthenticatedServerClient, createServiceRoleClient } from '@/lib/supabase'
import { lookupAdminStatus } from '@/lib/admin/authorization'
import { getServerUser } from '@/lib/auth'
import { AdminConsoleService } from '@/lib/admin/service'
import { AdminConsoleShell } from '@/components/admin/shell/AdminConsoleShell'
import { parseSidebarState, SIDEBAR_COOKIE } from '@/components/admin/shell/sidebar-state'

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

  const status = await lookupAdminStatus(supabase, user.id)
  // Reaches app/error.tsx, which offers a retry: a failed read says nothing about this account.
  if (status === 'unknown') throw new Error('Administrator access could not be checked')
  if (status !== 'admin') {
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
      attentionIncomplete={shell.attentionIncomplete}
      systemStatus={shell.systemStatus}
      hiddenNav={shell.buildersAvailable ? [] : ['/admin/builders']}
      sidebar={parseSidebarState(cookieStore.get(SIDEBAR_COOKIE)?.value)}
    >
      {children}
    </AdminConsoleShell>
  )
}
