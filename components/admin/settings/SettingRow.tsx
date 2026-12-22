import React from 'react'
import { AdminField } from '@/components/admin/ui/AdminField'
import { cn } from '@/lib/utils'

export interface SettingRowProps {
  label: string
  /** What the setting does, and who notices. */
  description: string
  error?: string
  /** One kit control. It gets its label, description and error from here. */
  children: React.ReactNode
}

/** One setting: name and description on the left, its control and error on the right. */
export function SettingRow({ label, description, error, children }: SettingRowProps) {
  return (
    <AdminField
      label={label}
      hint={description}
      error={error}
      className={cn(
        'border-b border-admin-border py-4 first:pt-0 last:border-b-0 last:pb-0',
        'sm:grid sm:grid-cols-[minmax(0,1fr)_11rem] sm:items-start sm:gap-x-8 sm:gap-y-1 sm:space-y-0',
        // The control sits next to the name and the description, its error below it.
        'sm:[&>:nth-child(2)]:row-span-2 sm:[&>:last-child]:col-start-2',
        // A switch is small enough to do that on a phone too.
        'max-sm:has-[>button]:grid max-sm:has-[>button]:grid-cols-[minmax(0,1fr)_auto] max-sm:has-[>button]:gap-x-4',
        '[&>label]:text-sm [&>button]:justify-self-end max-sm:[&>button]:row-span-2'
      )}
    >
      {children}
    </AdminField>
  )
}
