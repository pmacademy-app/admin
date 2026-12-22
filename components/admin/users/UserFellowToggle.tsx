'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { AccountControl } from '@/components/admin/users/detail-rows'
import { FellowTitleDialog } from '@/components/admin/users/FellowTitleDialog'

interface UserFellowToggleProps {
  userId: string
  isFellow: boolean
  /** Without a public portfolio there is nowhere to show the title, and the server refuses. */
  hasPublicPortfolio: boolean
  name: string
}

/** Gives or removes the Fellow title on someone's public portfolio. */
export function UserFellowToggle({ userId, isFellow, hasPublicPortfolio, name }: UserFellowToggleProps) {
  const router = useRouter()
  const [isRefreshing, startTransition] = React.useTransition()
  const [open, setOpen] = React.useState(false)
  const needsPortfolio = !isFellow && !hasPublicPortfolio

  return (
    <>
      <AccountControl
        title="Product Management Fellow"
        state={<AdminStatusBadge status={isFellow ? 'approved' : 'neutral'} label={isFellow ? 'Fellow' : 'Not a Fellow'} />}
        actions={
          <AdminButton size="sm" busy={isRefreshing} disabled={needsPortfolio} onClick={() => setOpen(true)}>
            {isFellow ? 'Remove title' : 'Make Fellow'}
          </AdminButton>
        }
      >
        Shows “Product Management Fellow at Prodily” on their public portfolio.
        {needsPortfolio && ' Their portfolio is private, so they have to publish it first.'}
      </AccountControl>
      <FellowTitleDialog
        person={open ? { userId, name, isFellow } : null}
        onClose={() => setOpen(false)}
        onSaved={() => startTransition(() => router.refresh())}
      />
    </>
  )
}
