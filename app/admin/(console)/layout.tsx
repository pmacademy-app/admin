import React from 'react'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { createAuthenticatedServerClient, createServiceRoleClient } from '@/lib/supabase'
import { isAdminUser } from '@/lib/admin/authorization'
import { getServerUser } from '@/lib/auth'
import { AdminConsoleService } from '@/lib/admin/service'
import { getNewBuildersCount } from '@/lib/admin/builders-service'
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

  // Live shell context: sidebar attention badges + header status chip.
  let attention: Record<string, number> | undefined
  let attentionTotal = 0
  let systemOnline = true
  try {
    // The Builders count never throws (0 when unreadable, e.g. before its migration runs).
    const [ctx, newBuilders] = await Promise.all([
      AdminConsoleService.getConsoleShellContext(),
      getNewBuildersCount(),
    ])
    attention = {
      '/admin/communications': ctx.attention.contactMessages + ctx.attention.failedEmails,
      '/admin/moderation':
        ctx.attention.pendingTestimonials + ctx.attention.pendingCapstones + ctx.attention.newFeedback,
      '/admin/system': ctx.attention.systemErrors,
      '/admin/builders': newBuilders,
    }
    attentionTotal = ctx.attentionTotal + newBuilders
    systemOnline = ctx.systemOnline
  } catch {
    // Shell context is best-effort; fall back to no badges / online.
  }

  return (
    <AdminConsoleShell
      user={adminUser}
      attention={attention}
      attentionTotal={attentionTotal}
      systemOnline={systemOnline}
    >
      {children}
    </AdminConsoleShell>
  )
}
