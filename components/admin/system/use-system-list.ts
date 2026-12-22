'use client'

import * as React from 'react'
import { useSearchParams } from 'next/navigation'
import type { SWRResponse } from 'swr'

type Changes = Record<string, string | number | boolean | null>

/**
 * Filters and page of a System list, kept in the address so Back works and a link opens the
 * same view. The list itself is fetched in the browser, so a change here does not load the
 * page from the server again.
 */
export function useUrlFilters() {
  const params = useSearchParams()

  const write = (changes: Changes, how: 'pushState' | 'replaceState') => {
    const next = new URLSearchParams(window.location.search)
    for (const [name, value] of Object.entries(changes)) {
      if (value === null || value === '' || value === false) next.delete(name)
      else next.set(name, String(value))
    }
    window.history[how](null, '', `?${next}`)
  }

  return {
    get: (name: string) => params.get(name) ?? '',
    page: Math.max(1, Math.floor(Number(params.get('page'))) || 1),
    /** Changing a filter goes back to page 1. */
    setFilter: (changes: Changes) => write({ ...changes, page: null }, 'pushState'),
    /** Typing replaces the address, so Back does not step through every word. */
    setSearch: (changes: Changes) => write({ ...changes, page: null }, 'replaceState'),
    setPage: (page: number) => write({ page: page === 1 ? null : page }, 'pushState'),
    /** Replaces an address that asked for a page the list does not have. */
    correctPage: (page: number) => write({ page: page === 1 ? null : page }, 'replaceState'),
  }
}

/**
 * What a list shows while other filters load: the rows already on screen, which the table dims.
 * Rows of the old filters are never shown as the answer to the new ones: once the request
 * fails there is nothing to show.
 */
export function usePreviousWhileLoading<T>(query: Pick<SWRResponse<T>, 'data' | 'error'>): T | undefined {
  const [previous, setPrevious] = React.useState<T>()
  if (query.data !== undefined && query.data !== previous) setPrevious(query.data)
  return query.data ?? (query.error ? undefined : previous)
}
