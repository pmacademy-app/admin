'use client'

import * as React from 'react'
import { AdminDialogFrame } from '@/components/admin/ui/AdminDialogFrame'
import { cn } from '@/lib/utils'

const SIZES = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl' } as const

export interface AdminDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode
  children: React.ReactNode
  /** Buttons, kept in view while the body scrolls. */
  footer?: React.ReactNode
  side?: 'left' | 'right'
  size?: keyof typeof SIZES
  /** Saving: Escape, an outside press and the close button do nothing meanwhile. */
  busy?: boolean
  /** Gets focus on opening. Defaults to the first field. */
  initialFocus?: React.RefObject<HTMLElement | null>
  className?: string
}

/** A side panel for the details of one row. Full width on phones. */
export function AdminDrawer({ side = 'right', size = 'md', className, ...frame }: AdminDrawerProps) {
  return (
    <AdminDialogFrame
      {...frame}
      placement={side}
      className={cn(SIZES[size], className)}
      bodyClassName="space-y-5"
    />
  )
}
