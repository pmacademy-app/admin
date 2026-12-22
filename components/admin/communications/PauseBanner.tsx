'use client'

import * as React from 'react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminRetryButton } from '@/components/admin/ui/AdminRetryButton'
import type { ApiResult } from '@/lib/api/client'

export interface PauseBannerProps {
  isPaused: boolean
  /** The settings could not be read. Pausing still works then. */
  isUnknown: boolean
  setPaused: (paused: boolean) => Promise<ApiResult<unknown>>
}

/** Whether optional email goes out at all, with the switch for all of it. */
export function PauseBanner({ isPaused, isUnknown, setPaused }: PauseBannerProps) {
  const [isAsking, setIsAsking] = React.useState(false)
  const pauseButton = (
    <AdminButton size="sm" onClick={() => setIsAsking(true)}>
      Pause all optional email
    </AdminButton>
  )

  return (
    <>
      {isUnknown ? (
        <AdminAlert
          variant="warning"
          title="The email settings could not be read"
          description="Nobody can say right now which emails are on, so the switches are locked. You can still pause everything."
          action={
            <span className="flex flex-wrap gap-2">
              <AdminRetryButton />
              {pauseButton}
            </span>
          }
        />
      ) : isPaused ? (
        <AdminAlert
          variant="warning"
          title="All optional email is paused"
          description="Only emails for signing in go out. Anything else whose turn comes while it is paused is dropped, not kept for later."
          action={
            <AdminButton size="sm" variant="primary" onClick={() => setIsAsking(true)}>
              Send optional email again
            </AdminButton>
          }
        />
      ) : (
        <AdminAlert
          variant="success"
          title="Optional email is going out"
          description="Each email below can be switched off on its own."
          action={pauseButton}
        />
      )}
      <AdminConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        {...(isPaused
          ? {
              title: 'Send optional email again?',
              description:
                'Every email that is switched on goes out again from now on. The ones that were dropped while it was paused do not come back by themselves. You can retry them on the Queue tab.',
              confirmLabel: 'Send email again',
            }
          : {
              title: 'Pause all optional email?',
              description:
                'Broadcasts, reminders, recaps, badge and certificate emails all stop. Emails waiting in the queue are dropped when their turn comes, not kept for later. Emails to confirm an address or reset a password still go out.',
              confirmLabel: 'Pause optional email',
              tone: 'danger' as const,
            })}
        onConfirm={() => setPaused(!isPaused)}
      />
    </>
  )
}
