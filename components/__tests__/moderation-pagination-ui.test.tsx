/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, press, render, type } from './helpers/dom'
import { capstone, feedback, pageOf, portfolio } from './helpers/moderation-fixtures'

// The moderation page reads only the open tab. The address (tab, status, q, page, capstone)
// decides what each list shows; a new tab, status or search starts at page 1.

const nav = vi.hoisted(() => ({ query: '', push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), redirect: vi.fn() }))
const services = vi.hoisted(() => ({
  getModerationQueuePage: vi.fn(),
  getPrivateFeedbackPage: vi.fn(),
  getCapstonesPage: vi.fn(),
  getCapstoneById: vi.fn(),
  getPortfoliosPage: vi.fn(),
  getQueuePage: vi.fn(),
  getUsersOverview: vi.fn(),
  loadOpsSignals: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: nav.refresh }),
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/admin/moderation',
  redirect: nav.redirect,
}))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/lib/api/client', () => ({ apiPost: vi.fn(), apiPatch: vi.fn() }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/lib/admin/feedback-service', () => ({
  FeedbackAdminService: {
    getModerationQueuePage: services.getModerationQueuePage,
    getPrivateFeedbackPage: services.getPrivateFeedbackPage,
  },
}))
vi.mock('@/lib/admin/moderation-service', async (importOriginal) => ({
  // The page uses the real URL helpers; only the database reads are replaced.
  ...(await importOriginal<typeof import('@/lib/admin/moderation-service')>()),
  ModerationService: {
    getCapstonesPage: services.getCapstonesPage,
    getCapstoneById: services.getCapstoneById,
    getPortfoliosPage: services.getPortfoliosPage,
  },
}))
vi.mock('@/lib/admin/fellow-request-service', () => ({
  FellowRequestAdminService: { getQueuePage: services.getQueuePage },
}))
vi.mock('@/lib/admin/service', () => ({ AdminConsoleService: { getUsersOverview: services.getUsersOverview } }))
vi.mock('@/lib/admin/ops-signals', () => ({ loadOpsSignals: services.loadOpsSignals }))

import AdminModerationPage from '@/app/admin/(console)/moderation/page'
import {
  ModerationWorkspace,
  type ModerationListData,
  type ModerationWaiting,
} from '@/components/admin/moderation/ModerationWorkspace'

const NO_CAPSTONE = { id: null, capstone: null, failed: false }
const NO_COUNTS = { all: 0, pending: 0, verified: 0 }

const openPage = (searchParams: Record<string, string | string[]>) =>
  AdminModerationPage({ searchParams: Promise.resolve(searchParams) })

/** Renders what the server answered for `query`. */
const show = (query: string, data: ModerationListData, waiting: ModerationWaiting = {}) => {
  nav.query = query
  return render(<ModerationWorkspace data={data} waiting={waiting} />)
}

const paramsOf = (method: typeof nav.push) => new URLSearchParams(String(method.mock.calls.at(-1)?.[0]).split('?')[1])
const tab = (label: string) => all('[role="tab"]').find((el) => el.textContent?.includes(label))!

beforeEach(() => {
  nav.query = ''
  vi.resetAllMocks()
  // The real redirect() throws to stop the render; the mock does the same.
  nav.redirect.mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  })
  services.loadOpsSignals.mockResolvedValue({
    attention: { pendingTestimonials: 4, newFeedback: 5, pendingCapstones: 33, fellowRequests: null },
  })
  services.getUsersOverview.mockResolvedValue({ users: [], total: 540 })
})

afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
})

describe('moderation page', () => {
  it('reads only the open tab, and the capstone in the address', async () => {
    services.getCapstonesPage.mockResolvedValue(pageOf([]))
    services.getCapstoneById.mockResolvedValue({ capstone: capstone('c9'), failed: false })

    const element = await openPage({ tab: 'capstones', status: 'reviewed', page: '3', capstone: 'c9' })

    expect(services.getCapstonesPage).toHaveBeenCalledWith({ status: 'reviewed', page: '3' })
    expect(services.getCapstoneById).toHaveBeenCalledWith('c9')
    for (const other of [
      services.getModerationQueuePage,
      services.getPrivateFeedbackPage,
      services.getPortfoliosPage,
      services.getQueuePage,
      services.getUsersOverview,
    ]) {
      expect(other).not.toHaveBeenCalled()
    }
    expect(element.props.data.open).toMatchObject({ id: 'c9', failed: false })
  })

  it.each([
    ['testimonials', services.getModerationQueuePage, 'pending'],
    ['feedback', services.getPrivateFeedbackPage, 'new'],
    ['capstones', services.getCapstonesPage, 'submitted'],
    ['fellow-requests', services.getQueuePage, 'pending'],
  ])('opens %s on what waits for a decision', async (name, load, status) => {
    load.mockResolvedValue(pageOf([]))
    await openPage({ tab: name })
    expect(load).toHaveBeenCalledWith({ status, page: null })
  })

  it('opens testimonials when the tab in the address does not exist', async () => {
    services.getModerationQueuePage.mockResolvedValue(pageOf([]))
    const element = await openPage({ tab: 'nope', status: 'nope' })
    expect(element.props.data.tab).toBe('testimonials')
    expect(services.getModerationQueuePage).toHaveBeenCalledWith({ status: 'pending', page: null })
  })

  it('puts the shared attention counts on the tabs', async () => {
    services.getCapstonesPage.mockResolvedValue(pageOf([]))
    nav.query = 'tab=capstones'
    await render(await openPage({ tab: 'capstones' }))
    expect(tab('Capstones').textContent).toBe('Capstones33')
    expect(tab('Testimonials').textContent).toBe('Testimonials4')
    // A count that could not be read is left out, not shown as zero.
    expect(tab('Fellow requests').textContent).toBe('Fellow requests')
  })

  it('says how many people have no public portfolio, or that it does not know', async () => {
    services.getPortfoliosPage.mockResolvedValue({
      ...pageOf([portfolio('1')]),
      counts: { all: 9, pending: 7, verified: 2 },
    })
    nav.query = 'tab=portfolios'
    await render(await openPage({ tab: 'portfolios', q: 'ada' }))
    expect(services.getPortfoliosPage).toHaveBeenCalledWith({ status: 'pending', page: null, q: 'ada' })
    expect(document.body.textContent).toContain('No public portfolio531')
    expect(document.body.textContent).toContain('To check7')

    services.getUsersOverview.mockResolvedValue({ users: [], total: 0, failed: true })
    await render(await openPage({ tab: 'portfolios' }))
    expect(document.body.textContent).toContain('No public portfolioUnavailable')
  })

  it('goes to the last page that has rows, keeping the filters', async () => {
    // 26 requests waited; the only one on page 2 was just approved.
    services.getQueuePage.mockResolvedValue(pageOf([], { total: 25, page: 2 }))
    await expect(openPage({ tab: 'fellow-requests', status: 'pending', page: '2' })).rejects.toThrow('NEXT_REDIRECT')
    expect(nav.redirect).toHaveBeenCalledWith('/admin/moderation?tab=fellow-requests&status=pending')
    // The target comes from the total already read: no second query.
    expect(services.getQueuePage).toHaveBeenCalledTimes(1)

    services.getPortfoliosPage.mockResolvedValue({ ...pageOf([], { total: 60, page: 99 }), counts: NO_COUNTS })
    await expect(openPage({ tab: 'portfolios', q: 'ada', page: '99' })).rejects.toThrow('NEXT_REDIRECT')
    expect(nav.redirect).toHaveBeenLastCalledWith('/admin/moderation?tab=portfolios&q=ada&page=3')
  })

  it('drops a parameter that is given twice', async () => {
    services.getPortfoliosPage.mockResolvedValue({ ...pageOf([]), counts: NO_COUNTS })
    await openPage({ tab: 'portfolios', q: ['a', 'b'], status: ['all', 'verified'] })
    expect(services.getPortfoliosPage).toHaveBeenCalledWith({ status: 'pending', page: null, q: null })
  })
})

describe('moderation lists', () => {
  const sixty: ModerationListData = {
    tab: 'capstones',
    list: pageOf([capstone('a', { status: 'reviewed' })], { total: 60, page: 2 }),
    open: NO_CAPSTONE,
  }

  it('shows the rows in the order the server sent them', async () => {
    await show('tab=capstones', {
      tab: 'capstones',
      list: pageOf([capstone('late', { status: 'reviewed' }), capstone('early')]),
      open: NO_CAPSTONE,
    })
    const rows = all('tbody tr').map((row) => row.textContent)
    expect(rows[0]).toContain('Capstone late')
    expect(rows[1]).toContain('Capstone early')
  })

  it('keeps the status when the page changes, and page 1 leaves no parameter', async () => {
    await show('tab=capstones&status=reviewed&page=2', sixty)
    expect(document.body.textContent).toContain('26–50 of 60')

    await click(button('Page 3'))
    expect(Object.fromEntries(paramsOf(nav.push))).toEqual({ tab: 'capstones', status: 'reviewed', page: '3' })
    await click(button('Page 1'))
    expect(paramsOf(nav.push).has('page')).toBe(false)
  })

  it('goes back to page 1 when the status changes, and the first status leaves no parameter', async () => {
    await show('tab=capstones&page=2', sixty)
    await click(button('Reviewed'))
    expect(Object.fromEntries(paramsOf(nav.push))).toEqual({ tab: 'capstones', status: 'reviewed' })

    await show('tab=capstones&status=reviewed', sixty)
    expect(button('Reviewed').getAttribute('aria-pressed')).toBe('true')
    await click(button('Waiting'))
    expect(Object.fromEntries(paramsOf(nav.push))).toEqual({ tab: 'capstones' })
  })

  it('starts a new tab clean', async () => {
    await show('tab=capstones&status=reviewed&page=2&capstone=a', sixty)
    await click(tab('Fellow requests'))
    expect(nav.push).toHaveBeenCalledWith('/admin/moderation?tab=fellow-requests', { scroll: false })
  })

  it('has no pager when everything fits on one page', async () => {
    await show('tab=fellow-requests', { tab: 'fellow-requests', list: pageOf([]) })
    expect(document.querySelector('nav[aria-label="Pagination"]')).toBeNull()
    expect(document.body.textContent).toContain('No request is waiting')
  })

  it('says the list could not be loaded instead of showing an empty one', async () => {
    await show('tab=testimonials', { tab: 'testimonials', list: pageOf([], { failed: true }) })
    expect(one('[role="alert"]').textContent).toContain('Testimonials could not be loaded')
    expect(document.body.textContent).not.toContain('Nothing is waiting')
    await click(button('Try again'))
    expect(nav.refresh).toHaveBeenCalledTimes(1)
  })

  it('lights up the chosen tab and shows a placeholder until its list is there', async () => {
    await show('tab=capstones', sixty)
    // Outside act, React commits the urgent state first and leaves the transition for later,
    // so what is on screen in between can be seen.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      tab('Fellow requests').click()
      await Promise.resolve()
      expect(tab('Fellow requests').getAttribute('aria-selected')).toBe('true')
      expect(one('[role="tabpanel"] [role="status"]').getAttribute('aria-label')).toBe('Loading fellow requests')
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true
    }
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    // The mocked router never answers, so the server's tab is the chosen one again.
    expect(tab('Capstones').getAttribute('aria-selected')).toBe('true')
  })
})

describe('moderation tabs', () => {
  it('moves the focus with the arrow keys without loading every tab on the way', async () => {
    await show('tab=testimonials', { tab: 'testimonials', list: pageOf([]) })
    const tabs = all('[role="tab"]')
    tabs[0].focus()
    await press(tabs[0], 'ArrowRight')
    expect(document.activeElement).toBe(tabs[1])
    await press(tabs[1], 'End')
    expect(document.activeElement).toBe(tabs.at(-1))
    await press(tabs.at(-1)!, 'ArrowRight')
    expect(document.activeElement).toBe(tabs[0])
    expect(nav.push).not.toHaveBeenCalled()

    await click(tabs[1])
    expect(nav.push).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledWith('/admin/moderation?tab=feedback', { scroll: false })
  })

  it('ties the open tab to its panel', async () => {
    await show('tab=feedback', { tab: 'feedback', list: pageOf([feedback('f1')]) })
    const controlled = all('[role="tab"][aria-controls]')
    expect(controlled.map((el) => el.textContent)).toEqual(['Feedback'])
    expect(document.getElementById(controlled[0].getAttribute('aria-controls')!)?.getAttribute('role')).toBe('tabpanel')
  })
})

describe('portfolio search', () => {
  const portfolios: ModerationListData = {
    tab: 'portfolios',
    list: { ...pageOf([portfolio('1')]), counts: { all: 80, pending: 70, verified: 10 } },
    totalUsers: 100,
  }
  const search = () => one<HTMLInputElement>('input[aria-label="Search portfolios"]')

  it('replaces the address once typing stops, and starts at page 1', async () => {
    vi.useFakeTimers()
    await show('tab=portfolios&page=3', portfolios)
    await type(search(), 'ada')
    expect(nav.replace).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTime(400))
    expect(nav.push).not.toHaveBeenCalled()
    expect(nav.replace).toHaveBeenCalledTimes(1)
    expect(Object.fromEntries(paramsOf(nav.replace))).toEqual({ tab: 'portfolios', q: 'ada' })
  })

  it('follows the address when Back changes it', async () => {
    vi.useFakeTimers()
    await show('tab=portfolios&q=ada', portfolios)
    const box = search()
    expect(box.value).toBe('ada')
    await show('tab=portfolios', portfolios)
    await act(async () => vi.advanceTimersByTime(1000))
    expect(box.value).toBe('')
    expect(nav.replace).not.toHaveBeenCalled()
    // Same element: the focus stays in the box.
    expect(search()).toBe(box)
  })

  it('keeps a status chosen a moment earlier, and its step in the history', async () => {
    vi.useFakeTimers()
    await show('tab=portfolios', portfolios)
    await type(search(), 'ali')
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      button('Fellows').click()
      await Promise.resolve()
      vi.advanceTimersByTime(400)
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true
    }
    // Replacing the status change that is still loading would lose it from Back.
    expect(nav.replace).not.toHaveBeenCalled()
    expect(Object.fromEntries(paramsOf(nav.push))).toEqual({ tab: 'portfolios', status: 'verified', q: 'ali' })
  })

  it('does not let a typed search cancel a tab change', async () => {
    vi.useFakeTimers()
    await show('tab=portfolios', portfolios)
    await type(search(), 'ali')
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      tab('Capstones').click()
      await Promise.resolve()
      vi.advanceTimersByTime(400)
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true
    }
    expect(nav.replace).not.toHaveBeenCalled()
    expect(nav.push).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledWith('/admin/moderation?tab=capstones', { scroll: false })
  })
})
