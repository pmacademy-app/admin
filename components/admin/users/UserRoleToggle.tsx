'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminInput } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AccountControl } from '@/components/admin/users/detail-rows'
import { apiPatch } from '@/lib/api/client'

interface UserRoleToggleProps {
  userId: string
  isAdmin: boolean
  email: string
}

/** Gives or removes access to this console. Giving it needs the acting admin's own password. */
export function UserRoleToggle({ userId, isAdmin, email }: UserRoleToggleProps) {
  const { toast } = useAdminToast()
  const router = useRouter()
  const [isRefreshing, startTransition] = React.useTransition()
  const [open, setOpen] = React.useState(false)
  const [password, setPassword] = React.useState('')
  const makeAdmin = !isAdmin

  const changeOpen = (next: boolean) => {
    setOpen(next)
    setPassword('')
  }

  const save = async () => {
    const result = await apiPatch('/api/admin/users', {
      targetUserId: userId,
      makeAdmin,
      ...(makeAdmin ? { currentPassword: password } : {}),
    })
    if (result.ok) {
      toast(makeAdmin ? `${email} is now an admin` : `${email} is now a learner`, 'success')
      startTransition(() => router.refresh())
    }
    return result
  }

  return (
    <>
      <AccountControl
        title="Console access"
        state={<AdminStatusBadge status={isAdmin ? 'admin' : 'learner'} />}
        actions={
          <AdminButton size="sm" busy={isRefreshing} onClick={() => setOpen(true)}>
            {isAdmin ? 'Remove admin access' : 'Make admin'}
          </AdminButton>
        }
      >
        {isAdmin
          ? 'Can open this console, change content, send emails and manage every account.'
          : 'Can use the learner app only.'}
      </AccountControl>
      <AdminConfirmDialog
        open={open}
        onOpenChange={changeOpen}
        title={makeAdmin ? `Make ${email} an admin?` : `Remove admin access from ${email}?`}
        description={
          makeAdmin
            ? 'They can open this console, send emails to learners, and change or delete any account.'
            : 'They can no longer open this console. Their learning progress stays.'
        }
        confirmLabel={makeAdmin ? 'Make admin' : 'Remove access'}
        tone={makeAdmin ? 'default' : 'danger'}
        onConfirm={save}
        confirmDisabled={makeAdmin && password.length === 0}
      >
        {makeAdmin && (
          <AdminField label="Your password" hint="Giving admin access needs your own password.">
            <AdminInput
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </AdminField>
        )}
      </AdminConfirmDialog>
    </>
  )
}
