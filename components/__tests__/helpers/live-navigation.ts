import * as React from 'react'
import { vi } from 'vitest'

/**
 * `next/navigation` for views that keep their filters in the address with `history.pushState`,
 * which Next reports back through `useSearchParams`. Use it as the module itself:
 * `vi.mock('next/navigation', () => import('./helpers/live-navigation'))`
 */
export const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }

const listeners = new Set<() => void>()
for (const how of ['pushState', 'replaceState'] as const) {
  const original = window.history[how].bind(window.history)
  window.history[how] = (...args) => {
    original(...args)
    listeners.forEach((listener) => listener())
  }
}
window.addEventListener('popstate', () => listeners.forEach((listener) => listener()))

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useRouter = () => router
export const usePathname = () => React.useSyncExternalStore(subscribe, () => window.location.pathname)
export function useSearchParams() {
  const search = React.useSyncExternalStore(subscribe, () => window.location.search)
  return React.useMemo(() => new URLSearchParams(search), [search])
}
