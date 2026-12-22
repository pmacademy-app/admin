import React from 'react'

/** Name, one line on what the tab is for, and the actions that belong to the whole list. */
export function SystemTabIntro({
  title,
  children,
  actions,
}: {
  title: string
  children: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0 space-y-1">
        <h2 className="text-base font-semibold text-admin-fg">{title}</h2>
        <p className="max-w-[75ch] text-sm leading-relaxed text-admin-fg-muted">{children}</p>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
