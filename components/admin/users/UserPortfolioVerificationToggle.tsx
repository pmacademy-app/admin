'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AccountControl } from '@/components/admin/users/detail-rows'
import { apiPost } from '@/lib/api/client'

type Override = 'verified' | 'rejected' | null

interface UserPortfolioVerificationToggleProps {
  userId: string
  isVerified: boolean
  override: Override
  name: string
}

const EXPLANATION: Record<'verified' | 'rejected' | 'automatic', string> = {
  verified: 'An admin turned it on. It stays on even if the profile loses something.',
  rejected: 'An admin turned it off. It stays off even when the profile is complete.',
  automatic: 'The badge next to their name on the public portfolio. It comes and goes by itself as the profile is filled in.',
}

const CHOICES: Array<{ value: Override; button: string; description: string; done: string }> = [
  {
    value: 'verified',
    button: 'Always show',
    description: 'The badge shows on their public portfolio, whatever the profile contains, until an admin changes it.',
    done: 'The badge now always shows',
  },
  {
    value: 'rejected',
    button: 'Never show',
    description: 'The badge disappears from their public portfolio and stays away, even when the profile is complete.',
    done: 'The badge is now hidden',
  },
  {
    value: null,
    button: 'Back to automatic',
    description: 'The badge shows when the profile meets every requirement, and disappears when it does not.',
    done: 'The badge is automatic again',
  },
]

/** The "Profile complete" badge works by itself. An admin can fix it on or off for one person. */
export function UserPortfolioVerificationToggle({
  userId,
  isVerified,
  override,
  name,
}: UserPortfolioVerificationToggleProps) {
  const { toast } = useAdminToast()
  const router = useRouter()
  const [isRefreshing, startTransition] = React.useTransition()
  const [open, setOpen] = React.useState(false)
  const [choice, setChoice] = React.useState(CHOICES[0])

  const save = async () => {
    const result = await apiPost(`/api/admin/users/${userId}/portfolio-verification`, {
      override: choice.value,
      // The server refuses when another admin has changed it since.
      expectedOverride: override,
    })
    if (result.ok) toast(`${choice.done} for ${name}`, 'success')
    if (result.ok || result.error.status === 409) startTransition(() => router.refresh())
    return result
  }

  return (
    <>
      <AccountControl
        title="“Profile complete” badge"
        state={
          <>
            <AdminStatusBadge status={isVerified ? 'active' : 'neutral'} label={isVerified ? 'Showing' : 'Not showing'} />
            {override && <AdminStatusBadge status="override" label="Set by an admin" />}
          </>
        }
        actions={CHOICES.filter((option) => option.value !== override).map((option) => (
          <AdminButton
            key={option.button}
            size="sm"
            disabled={isRefreshing}
            onClick={() => {
              setChoice(option)
              setOpen(true)
            }}
          >
            {option.button}
          </AdminButton>
        ))}
      >
        {EXPLANATION[override ?? 'automatic']}
      </AccountControl>
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`${choice.button} for ${name}?`}
        description={choice.description}
        confirmLabel={choice.button}
        onConfirm={save}
      />
    </>
  )
}
