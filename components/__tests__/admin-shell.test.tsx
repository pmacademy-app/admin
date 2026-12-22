/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { AdminSearchResponse } from '@/lib/api/contracts/admin'
import { all, button, cleanup, click, deferred, one, press, render, type, wait } from './helpers/dom'

type Answer = { ok: true; data: AdminSearchResponse } | { ok: false }

const nav = vi.hoisted(() => ({ pathname: '/admin', search: '' }))
const apiGet = vi.hoisted(() => vi.fn())
const signOutAdmin = vi.hoisted(() => vi.fn())

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock('next/link', () => ({
  default: (props: React.ComponentProps<'a'>) => (
    <a
      {...props}
      onClick={(event) => {
        event.preventDefault()
        props.onClick?.(event)
      }}
    />
  ),
}))
vi.mock('@/lib/api/client', () => ({ apiGet }))
vi.mock('@/lib/admin/session', () => ({ signOutAdmin }))

import { AdminHeader } from '@/components/admin/shell/AdminHeader'
import { AdminMobileNav } from '@/components/admin/shell/AdminMobileNav'
import { AdminSidebar } from '@/components/admin/shell/AdminSidebar'
import { parseSidebarState, SIDEBAR_COOKIE } from '@/components/admin/shell/sidebar-state'
import { AdminToastProvider, useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'

const USER = { name: 'Mina Admin', email: 'mina@example.test' }

beforeEach(() => {
  nav.pathname = '/admin'
  nav.search = ''
  vi.resetAllMocks()
})
afterEach(async () => {
  await cleanup()
  document.cookie = `${SIDEBAR_COOKIE}=; path=/; max-age=0`
})

function found(...names: string[]): Answer {
  const users = names.map((name) => ({
    id: name,
    title: name,
    subtitle: `${name}@example.test`,
    category: 'users' as const,
    href: `/admin/users?q=${name}`,
  }))
  const results = { users, curriculum: [], certificates: [], communications: [] }
  return { ok: true, data: { success: true, query: '', results, total: users.length } }
}

describe('quick search', () => {
  const field = () => one<HTMLInputElement>('input[role="combobox"]')
  const options = () => all('[role="option"]').map((el) => el.querySelector('span span')?.textContent)
  const openSearch = async () => {
    await render(<AdminHeader user={USER} />)
    await press(document.body, 'k', { ctrlKey: true })
    await wait(20)
  }
  /** Types and lets the pause before a request pass. */
  const search = async (query: string) => {
    await type(field(), query)
    await wait(230)
  }

  it('never shows a slow answer under a newer query', async () => {
    const answers: Record<string, ReturnType<typeof deferred<Answer>>> = { an: deferred(), anna: deferred() }
    apiGet.mockImplementation((url: string) => answers[new URL(url, 'http://x').searchParams.get('q')!].promise)
    await openSearch()
    await search('an')
    await search('anna')
    expect(apiGet.mock.calls[0][1].signal.aborted).toBe(true)

    answers.anna.resolve(found('Anna'))
    await wait()
    answers.an.resolve(found('Andre', 'Anil'))
    await wait()
    expect(options()).toEqual(['Anna'])
  })

  it('says a failed search failed, and searches again on request', async () => {
    apiGet.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce(found('Anna'))
    await openSearch()
    await search('anna')
    expect(document.body.textContent).toContain('The search did not work.')
    expect(document.body.textContent).not.toContain('Nothing matches')

    await click(button('Try again'))
    await wait(230)
    expect(options()).toEqual(['Anna'])
  })

  it('says when nothing matches', async () => {
    apiGet.mockResolvedValue(found())
    await openSearch()
    await search('zzz')
    expect(document.body.textContent).toContain('Nothing matches “zzz”.')
  })

  it('moves through results with the arrow keys and opens one with Enter', async () => {
    apiGet.mockResolvedValue(found('Anna', 'Ben'))
    await openSearch()
    await search('ann')
    const active = () => document.getElementById(field().getAttribute('aria-activedescendant')!)?.textContent
    expect(active()).toContain('Anna')
    await press(field(), 'ArrowDown')
    expect(active()).toContain('Ben')
    await press(field(), 'ArrowDown')
    expect(active()).toContain('Anna')
    await press(field(), 'Enter')
    await wait(20)
    expect(all('[role="dialog"]')).toHaveLength(0)
  })

  it('has a button whose name matches what it shows', async () => {
    await render(<AdminHeader user={USER} />)
    expect(button('Quick search').textContent).toContain('Quick search')
  })
})

describe('header', () => {
  it('drops a group that would only repeat the page', async () => {
    nav.pathname = '/admin/system'
    await render(<AdminHeader user={USER} />)
    expect(one('nav[aria-label="Breadcrumb"]').textContent).toBe('System')
  })

  it('opens the bell, closes it on Escape and gives focus back', async () => {
    const items = [{ id: 'errors', label: 'Error groups', count: 8, href: '/admin/system', severity: 'critical' as const }]
    await render(<AdminHeader user={USER} attentionItems={items as never} />)
    const bell = button('Needs attention: 8 items')
    bell.focus()
    await click(bell)
    await wait(20)
    expect(bell.getAttribute('aria-expanded')).toBe('true')
    expect(document.body.textContent).toContain('Error groups')
    await press(one('[role="dialog"] a'), 'Escape')
    await wait(20)
    expect(bell.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(bell)
  })

  it('signs out once, however often it is pressed', async () => {
    signOutAdmin.mockReturnValue(deferred().promise)
    await render(<AdminHeader user={USER} />)
    await click(button('Sign out'))
    await click(button('Sign out'))
    expect(signOutAdmin).toHaveBeenCalledTimes(1)
  })
})

describe('sidebar', () => {
  const current = () => all('a[aria-current="page"]').map((a) => a.textContent)

  it.each([
    ['/admin/users/42', '', 'Users'],
    ['/admin/settings', 'section=onboarding', 'Onboarding'],
    ['/admin/settings', 'section=email', 'Settings'],
    ['/admin/analytics/funnel', 'range=7d', 'Activation funnel'],
    ['/admin/curriculum/strategy/lesson-1', '', 'Curriculum'],
  ])('marks one page for %s?%s', async (pathname, search, name) => {
    nav.pathname = pathname
    nav.search = search
    await render(<AdminSidebar user={USER} />)
    expect(current()).toEqual([name])
  })

  it('says what a count means', async () => {
    await render(<AdminSidebar user={USER} attention={{ '/admin/moderation': 205 }} />)
    expect(one('a[href="/admin/moderation"]').textContent).toBe('Moderation205 waiting')
  })

  it('remembers folded groups and the narrow form', async () => {
    await render(<AdminSidebar user={USER} />)
    await click(button('Learning'))
    await click(button('Collapse sidebar'))
    const saved = document.cookie.match(new RegExp(`${SIDEBAR_COOKIE}=([^;]*)`))?.[1]
    const state = parseSidebarState(saved)
    expect(state).toEqual({ collapsed: true, closedGroups: ['Learning'] })

    await cleanup()
    await render(<AdminSidebar user={USER} initialState={{ ...state, collapsed: false }} />)
    expect(button('Learning').getAttribute('aria-expanded')).toBe('false')
    expect(all('a[href="/admin/curriculum"]')).toHaveLength(0)
  })

  it('keeps the page being shown when its group is folded', async () => {
    nav.pathname = '/admin/curriculum'
    await render(<AdminSidebar user={USER} initialState={{ collapsed: false, closedGroups: ['Learning'] }} />)
    expect(current()).toEqual(['Curriculum'])
    expect(all('a[href="/admin/leaderboard"]')).toHaveLength(0)
  })
})

describe('phone navigation', () => {
  it('counts everything that waits outside the four tabs under More', async () => {
    await render(<AdminMobileNav attention={{ '/admin/system': 8, '/admin/builders': 3, '/admin/moderation': 205 }} />)
    const more = all('button').find((el) => el.textContent?.endsWith('More'))!
    expect(more.querySelector('.sr-only')?.textContent).toBe('11 waiting')
    expect(one('a[href="/admin/moderation"] .sr-only').textContent).toBe('205 waiting')
  })

  it('lights up More on a page that has no tab', async () => {
    nav.pathname = '/admin/security'
    await render(<AdminMobileNav user={USER} />)
    expect(all('nav a[aria-current="page"]')).toHaveLength(0)
    await click(all('nav button')[0])
    await wait(20)
    expect(one('[role="dialog"] a[aria-current="page"]').textContent).toBe('Security')
  })
})

describe('toasts', () => {
  it('announces an error at once and lets it be dismissed', async () => {
    function Page() {
      const { toast } = useAdminToast()
      return <AdminButton onClick={() => toast('Not saved. Try again.', 'error')}>Save</AdminButton>
    }
    await render(<AdminToastProvider><Page /></AdminToastProvider>)
    await click(button('Save'))
    expect(one('[role="alert"]').textContent).toBe('Not saved. Try again.')
    await click(button('Dismiss'))
    expect(all('[role="alert"]')).toHaveLength(0)
  })
})
