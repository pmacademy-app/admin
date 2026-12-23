import React from 'react'

/** Label/value pair used inside admin detail drawers. */
export function AdminDetailItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-admin-border bg-admin-surface-raised p-3 [overflow-wrap:anywhere]">
      <p className="text-xs font-medium text-admin-fg-subtle">{label}</p>
      <div className="mt-1">{value}</div>
    </div>
  )
}
