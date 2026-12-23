/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from './helpers/dom'
import { useLeaveGuard } from '@/components/admin/ui/use-leave-guard'

// Links and closing the tab are covered where the guard is used. This is browser Back.

function Page({ unsaved }: { unsaved: boolean }) {
  const { leavingTo } = useLeaveGuard(unsaved)
  return <p>{leavingTo ?? 'here'}</p>
}

/** The browser is about to show another entry of its history. */
async function traverse(url: string, over: { navigationType?: string; cancelable?: boolean } = {}) {
  const event = Object.assign(new Event('navigate', { cancelable: over.cancelable ?? true }), {
    navigationType: over.navigationType ?? 'traverse',
    destination: { url: new URL(url, window.location.href).href },
  })
  await act(async () => (window as unknown as { navigation: EventTarget }).navigation.dispatchEvent(event))
  return event.defaultPrevented
}

beforeEach(() => {
  Object.defineProperty(window, 'navigation', { value: new EventTarget(), configurable: true })
})
afterEach(async () => {
  await cleanup()
  Reflect.deleteProperty(window, 'navigation')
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
