/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { followLink, installNavigation, traverse } from './helpers/browser-back'
import { cleanup, render } from './helpers/dom'
import { useLeaveGuard } from '@/components/admin/ui/use-leave-guard'

// Closing the tab is covered where the guard is used. This is browser Back, and links inside one page.

function Page({ unsaved, formParam }: { unsaved: boolean; formParam?: string }) {
  const { leavingTo } = useLeaveGuard(unsaved, formParam)
  return <p>{leavingTo ?? 'here'}</p>
}

let removeNavigation: () => void
beforeEach(() => {
  removeNavigation = installNavigation()
})
afterEach(async () => {
  await cleanup()
  removeNavigation()
  window.history.replaceState(null, '', '/')
})

describe('browser Back with unsaved text', () => {
  it('stops, and says where it was going', async () => {
    const page = await render(<Page unsaved />)
    expect(await traverse('/admin/users?q=ada')).toBe(true)
    expect(page.textContent).toBe('/admin/users?q=ada')
  })

  it('goes on when nothing is lost', async () => {
    const page = await render(<Page unsaved={false} />)
    expect(await traverse('/admin/users')).toBe(false)
    await render(<Page unsaved />)
    // The same page with another filter or drawer keeps what was typed.
    expect(await traverse('?tab=capstones')).toBe(false)
    // The page pushes its own steps; links are caught before that.
    expect(await traverse('/admin/users', { navigationType: 'push' })).toBe(false)
    expect(page.textContent).toBe('here')
  })

  it('does not claim to have stopped what the browser does not let it stop', async () => {
    const page = await render(<Page unsaved />)
    expect(await traverse('/admin/users', { cancelable: false })).toBe(false)
    expect(page.textContent).toBe('here')
  })
})

describe.each([
  ['browser Back', traverse],
  ['a link', followLink],
])('%s inside a page that shows one tab at a time', (_, go) => {
  beforeEach(() => window.history.replaceState(null, '', '/admin/communications?tab=contact&page=2'))

  it('stops when another tab takes the form away', async () => {
    const page = await render(<Page unsaved formParam="tab" />)
    expect(await go('/admin/communications?tab=queue')).toBe(true)
    expect(page.textContent).toBe('/admin/communications?tab=queue')
    // No tab in the address opens the first one.
    expect(await go('/admin/communications')).toBe(true)
  })

  it.each(['?tab=contact&page=3', '?tab=contact', '?tab=contact&page=2#notes'])('goes on for %s', async (href) => {
    const page = await render(<Page unsaved formParam="tab" />)
    expect(await go(href)).toBe(false)
    expect(page.textContent).toBe('here')
  })

  it('goes on when nothing was typed', async () => {
    await render(<Page unsaved={false} formParam="tab" />)
    expect(await go('/admin/communications?tab=queue')).toBe(false)
  })

  it('goes on in a page that keeps its form in every tab', async () => {
    await render(<Page unsaved />)
    expect(await go('/admin/communications?tab=queue')).toBe(false)
  })
})
