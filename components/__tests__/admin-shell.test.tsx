/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import type { AdminSearchResponse } from '@/lib/api/contracts/admin'
import type { AdminAttentionItem } from '@/lib/admin/types'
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
import { buildAttentionItems, buildNavBadges, UNREACHABLE_SIGNALS, type OpsSignals } from '@/lib/admin/ops-signals'

const ITEM: AdminAttentionItem = {
  id: 'contact',
  label: 'New contact messages',
  count: 4,
  severity: 'warning',
  href: '/admin/communications?tab=contact',
  actionLabel: 'Reply',
}
const USER = { name: 'Mina Admin', email: 'mina@example.test' }

const signalsWith = (attention: Partial<OpsSignals['attention']>): OpsSignals => {
  const none = UNREACHABLE_SIGNALS('2026-12-23T00:00:00.000Z')
  return { ...none, attention: { ...none.attention, ...attention } }
}
const waiting = (attention: Partial<OpsSignals['attention']>) => buildAttentionItems(signalsWith(attention))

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
    await render(<AdminHeader user={USER} attentionItems={waiting({ systemAlerts: 8 })} />)
    const bell = button('Needs attention: 8 items, some urgent')
    bell.focus()
    await click(bell)
    await wait(20)
    expect(bell.getAttribute('aria-expanded')).toBe('true')
    expect(one('[role="dialog"] a').textContent).toContain('Urgent. View alerts in System')
    await press(one('[role="dialog"] a'), 'Escape')
    await wait(20)
    expect(bell.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(bell)
  })

  it('is red only when something is urgent', async () => {
    const dot = () => one('button[aria-label^="Needs attention"] span').className
    await render(<AdminHeader user={USER} attentionItems={waiting({ newFeedback: 64 })} />)
    expect(dot()).toContain('bg-admin-warning')
    await render(<AdminHeader user={USER} attentionItems={waiting({ newFeedback: 64, failedEmails: 1 })} />)
    expect(dot()).toContain('bg-admin-danger')
  })

  it('lists the same counts as the sidebar, under the same names', async () => {
    const signals = signalsWith({
      systemAlerts: 8, failedEmails: 3, contactMessages: 25, pendingCapstones: 105,
      pendingTestimonials: 25, newFeedback: 64, fellowRequests: 11, newBuilders: 2,
    })
    await render(
      <>
        <AdminSidebar attention={buildNavBadges(signals)} />
        <AdminHeader user={USER} attentionItems={buildAttentionItems(signals)} />
      </>
    )
    const inSidebar = Object.fromEntries(
      all('aside a')
        .filter((link) => link.textContent?.endsWith(' waiting'))
        .map((link) => link.textContent!.match(/^(\D+)(\d+) waiting$/)!.slice(1))
    )
    await click(button('Needs attention: 243 items, some urgent'))
    await wait(20)
    const inBell: Record<string, number> = {}
    for (const row of all('[role="dialog"] li')) {
      const [, page, count] = row.textContent!.match(/ in (\D+)(\d+)$/)!
      inBell[page] = (inBell[page] ?? 0) + Number(count)
    }
    expect(Object.entries(inBell).map(([page, count]) => [page, String(count)]).sort()).toEqual(
      Object.entries(inSidebar).sort()
    )
  })

  it('promises an empty list only when every count was read', async () => {
    await render(<AdminHeader user={USER} />)
    await click(button('Needs attention: nothing'))
    await wait(20)
    expect(one('[role="dialog"]').textContent).toContain('Nothing is waiting.')
  })

  it.each([
    ['an empty list', [], 'Needs attention: nothing'],
    ['a list with items', [ITEM], 'Needs attention: 4 items'],
  ] as const)('says when a count is missing from %s', async (_name, items, label) => {
    await render(<AdminHeader user={USER} attentionItems={[...items]} attentionIncomplete />)
    await click(button(label))
    await wait(20)
    const list = one('[role="dialog"]').textContent
    expect(list).toContain('Some counts could not be read')
    expect(list).not.toContain('Nothing is waiting')
  })
})

describe('account menu', () => {
  it('says who is signed in and signs out once, however often it is pressed', async () => {
    signOutAdmin.mockReturnValue(deferred().promise)
    await render(<AdminHeader user={USER} />)
    expect(document.body.textContent).not.toContain('Sign out')
    await click(button('Account: Mina Admin'))
    await wait(20)
    const menu = one('[role="menu"]')
    expect(menu.textContent).toContain('mina@example.test')
    expect(menu.textContent).toContain('Administrator')

    await click(one('[role="menuitem"]'))
    expect(one('[role="menuitem"]').textContent).toBe('Signing out…')
    await click(one('[role="menuitem"]'))
    expect(signOutAdmin).toHaveBeenCalledTimes(1)
  })
})

describe('sidebar', () => {
  const current = () => all('a[aria-current="page"]').map((a) => a.textContent)

  it.each([
    ['/admin/users/42', '', 'Users'],
    ['/admin/settings', 'section=onboarding', 'Settings'],
    ['/admin/analytics/funnel', 'range=7d', 'Activation funnel'],
    ['/admin/curriculum/strategy/lesson-1', '', 'Curriculum'],
  ])('marks one page for %s?%s', async (pathname, search, name) => {
    nav.pathname = pathname
    nav.search = search
    await render(<AdminSidebar />)
    expect(current()).toEqual([name])
  })

  it('says what a count means', async () => {
    await render(<AdminSidebar attention={{ '/admin/moderation': 205 }} />)
    expect(one('a[href="/admin/moderation"]').textContent).toBe('Moderation205 waiting')
  })

  it('remembers folded groups and the narrow form', async () => {
    await render(<AdminSidebar />)
    await click(button('Learning'))
    await click(button('Collapse sidebar'))
    const saved = document.cookie.match(new RegExp(`${SIDEBAR_COOKIE}=([^;]*)`))?.[1]
    const state = parseSidebarState(saved)
    expect(state).toEqual({ collapsed: true, closedGroups: ['Learning'] })

    await cleanup()
    await render(<AdminSidebar initialState={{ ...state, collapsed: false }} />)
    expect(button('Learning').getAttribute('aria-expanded')).toBe('false')
    expect(all('a[href="/admin/curriculum"]')).toHaveLength(0)
  })

  it('keeps the page being shown when its group is folded', async () => {
    nav.pathname = '/admin/curriculum'
    await render(<AdminSidebar initialState={{ collapsed: false, closedGroups: ['Learning'] }} />)
    expect(current()).toEqual(['Curriculum'])
    expect(all('a[href="/admin/leaderboard"]')).toHaveLength(0)
  })
})

describe('sidebar on a short window', () => {
  /** A list 300px high, with the current page at `top`. */
  const layOut = (top: number) =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('nav')) return new DOMRect(0, 0, 200, 300)
      return new DOMRect(0, top - one('aside nav').scrollTop, 200, 34)
    })
  afterEach(() => vi.restoreAllMocks())

  it('brings the current page into view, on load and after going to another', async () => {
    layOut(500)
    nav.pathname = '/admin/settings'
    await render(<AdminSidebar />)
    expect(one('aside nav').scrollTop).toBe(274)

    layOut(20)
    nav.pathname = '/admin/users'
    await render(<AdminSidebar />)
    expect(one('aside nav').scrollTop).toBeLessThanOrEqual(0) // a browser stops at the top
  })

  it('stays where it is when the current page is already in view', async () => {
    layOut(120)
    nav.pathname = '/admin/users'
    await render(<AdminSidebar />)
    expect(one('aside nav').scrollTop).toBe(0)
  })

  it('says when there is more below', async () => {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(600)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300)
    await render(<AdminSidebar />)
    expect(one('aside nav').hasAttribute('data-more-end')).toBe(true)
    expect(one('aside nav').hasAttribute('data-more-start')).toBe(false)
  })

  it('has no heading over a single entry, and never hides that entry', async () => {
    await render(<AdminSidebar initialState={{ collapsed: false, closedGroups: ['Settings', 'Overview'] }} />)
    expect(all('aside nav button').map((el) => el.textContent)).not.toContain('Settings')
    expect(all('a[href="/admin/settings"]')).toHaveLength(1)
    expect(all('a[href="/admin"][aria-current]')).toHaveLength(1)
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
