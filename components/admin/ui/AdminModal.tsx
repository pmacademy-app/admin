'use client'

import React from 'react'
import { AdminDialogFrame } from '@/components/admin/ui/AdminDialogFrame'
import { cn } from '@/lib/utils'

const SIZES = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
} as const

export interface AdminModalProps {
  open: boolean
  onClose: () => void
  title: string
  description?: React.ReactNode
  children: React.ReactNode
  /** Buttons, kept in view while the body scrolls. Usually Cancel and one primary action. */
  footer?: React.ReactNode
  size?: keyof typeof SIZES
  /** Saving or sending: Escape, an outside press and the close button do nothing meanwhile. */
  busy?: boolean
  /** Gets focus on opening. Defaults to the first field. */
  initialFocus?: React.RefObject<HTMLElement | null>
  /** The part that scrolls. For `useShowProblem`. */
  bodyRef?: React.RefObject<HTMLDivElement | null>
  className?: string
}

/** A dialog for a form or a longer read. A full-width sheet on phones. */
export function AdminModal({ onClose, size = 'md', className, ...frame }: AdminModalProps) {
  return (
    <AdminDialogFrame
      {...frame}
      onOpenChange={(open) => !open && onClose()}
      className={cn(SIZES[size], className)}
      bodyClassName="space-y-5"
    />
  )
}
