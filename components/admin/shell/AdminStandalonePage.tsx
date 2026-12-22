import React from 'react'

/** A short message on an otherwise empty page, for the pages outside the console shell. */
export function AdminStandalonePage({
  title,
  description,
  errorId,
  children,
}: {
  title: string
  description: string
  /** Helps find the error in the logs. */
  errorId?: string
  /** The way on: a button or a link. */
  children: React.ReactNode
}) {
  return (
    <main className="admin-console flex min-h-dvh items-center justify-center bg-admin-bg p-4 text-admin-fg">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-admin-border bg-admin-surface p-8 text-center shadow-card">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-sm leading-relaxed text-admin-fg-muted">{description}</p>
        {errorId && (
          <p className="rounded-lg bg-admin-surface-raised px-3 py-2 text-xs tabular-nums text-admin-fg-muted break-all">
            Error ID: {errorId}
          </p>
        )}
        <div className="flex justify-center">{children}</div>
      </div>
    </main>
  )
}
