'use client'

import * as React from 'react'

/**
 * Provides the Admin Console shell root element (the `.admin-console` div).
 *
 * Dialogs and popovers mount inside it rather than in `document.body`, so they share the
 * console's font, colour and stacking. The kit's dialogs already do. Outside the console
 * (login, error pages) this is null; pass `container={shellRef ?? undefined}`, because Base UI
 * waits forever for a `null` container.
 */
const AdminShellContext = React.createContext<React.RefObject<HTMLElement | null> | null>(null)

export function AdminShellProvider({
  children,
  shellRef,
}: {
  children: React.ReactNode
  shellRef: React.RefObject<HTMLElement | null>
}) {
  return (
    <AdminShellContext.Provider value={shellRef}>
      {children}
    </AdminShellContext.Provider>
  )
}

export function useAdminShell() {
  return React.useContext(AdminShellContext)
}