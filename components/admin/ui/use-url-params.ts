'use client'

import * as React from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

export type UrlParamChanges = Record<string, string | number | null | undefined>

/**
 * Search, filters, sort and page of a list that the server reads, kept in the address: a link
 * opens the same view and Back works. An empty value takes the parameter out.
 *
 * `params` is what the person chose last. The server answers a moment later, so controls read
 * from here and do not jump back while the list loads.
 */
export function useUrlParams() {
  const router = useRouter()
  const pathname = usePathname()
  const committed = useSearchParams().toString()
  const [isPending, startTransition] = React.useTransition()
  const [{ query: chosen, adds }, setChosen] = React.useOptimistic({ query: committed, adds: false })

  const setParams = (changes: UrlParamChanges, how: 'push' | 'replace' = 'push') => {
    const next = new URLSearchParams(chosen)
    for (const [name, value] of Object.entries(changes)) {
      if (value === null || value === undefined || value === '') next.delete(name)
      else next.set(name, String(value))
    }
    const query = next.toString()
    if (query === chosen) return
    // Replacing an address that has not loaded yet would swallow its history entry.
    const method = adds ? 'push' : how
    startTransition(() => {
      setChosen({ query, adds: method === 'push' })
      router[method](query ? `${pathname}?${query}` : pathname, { scroll: false })
    })
  }

  return {
    params: new URLSearchParams(chosen),
    /** A new list is loading. The rows on screen still belong to the old one. */
    isPending,
    setParams,
    /** Changing a filter goes back to page 1. */
    setFilter: (changes: UrlParamChanges) => setParams({ ...changes, page: null }),
    /** Typing replaces the address, so Back does not step through every word. */
    setSearch: (changes: UrlParamChanges) => setParams({ ...changes, page: null }, 'replace'),
    setPage: (page: number) => setParams({ page: page > 1 ? page : null }),
    /** Reads the list again after something was saved. */
    refresh: () => startTransition(() => router.refresh()),
  }
}
