/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const { loaders, apiPost, refresh, toast } = vi.hoisted(() => ({
  loaders: {
    loadDashboardKpis: vi.fn(),
    loadDashboardStartedLearners: vi.fn(),
    loadDashboardSeries: vi.fn(),
    loadDashboardFunnel: vi.fn(),
    loadDashboardAttention: vi.fn(),
    loadDashboardRecentActivity: vi.fn(),
    loadDashboardSystemSnapshot: vi.fn(),
  },
  apiPost: vi.fn(),
  refresh: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('@/lib/admin/dashboard-service', () => loaders)
vi.mock('@/lib/api/client', () => ({ apiPost }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
}))

function stub(name: string) {
  return function Stub(props: Record<string, unknown>) {
    const items = (props.items ?? props.stages ?? props.data) as unknown[] | undefined
    return <div data-testid={name} data-count={items?.length ?? 0} data-failed={String(props.failed ?? props.partial ?? false)} />
  }
}

vi.mock('@/components/admin/dashboard/AdminAttentionCenter', () => ({ AdminAttentionCenter: stub('attention') }))
vi.mock('@/components/admin/dashboard/AdminFunnelChart', () => ({ AdminFunnelChart: stub('funnel') }))
vi.mock('@/components/admin/dashboard/AdminRecentActivityList', () => ({ AdminRecentActivityList: stub('recent') }))
vi.mock('@/components/admin/dashboard/AdminSystemSnapshot', () => ({ AdminSystemSnapshot: stub('snapshot') }))
vi.mock('@/components/admin/ui/charts-lazy', () => ({
  AdminLearnerActivityChartLazy: stub('learner-chart'),
  AdminLearningActivityChartLazy: stub('learning-chart'),
}))
vi.mock('@/components/admin/ui/AdminLoadWarning', () => ({
  AdminLoadWarning: ({ message }: { message: string }) => <div role="alert">{message}</div>,
}))

import { OverviewAttention } from '@/components/admin/dashboard/OverviewAttention'
import { OverviewKpis, OverviewStartedLearnersKpi } from '@/components/admin/dashboard/OverviewKpis'
import { OverviewCharts } from '@/components/admin/dashboard/OverviewCharts'
import { OverviewFunnel } from '@/components/admin/dashboard/OverviewFunnel'
import { OverviewRecentActivity } from '@/components/admin/dashboard/OverviewRecentActivity'
import { OverviewSystemSnapshot } from '@/components/admin/dashboard/OverviewSystemSnapshot'
import { AdminDashboardRefreshButton } from '@/components/admin/ui/AdminDashboardRefreshButton'

const RANGE = { rangeKey: '7d' as const, from: null, to: null }
/** 7 days up to 6:30 PM on 20 December in India. */
const RESOLVED_RANGE = {
  key: '7d',
  start: new Date('2026-12-13T18:30:00.000Z'),
  end: new Date('2026-12-20T13:00:00.000Z'),
  timeZone: 'Asia/Kolkata',
}
const KPIS = {
  totalUsers: 1234,
  activeLearners: 5,
  newUsers: 3,
  startedLearners: 2,
  lessonsCompleted: 9,
  courseCompletionPct: 12,
  xpEarned: 400,
  certificatesIssued: 1,
  trends: {
    totalUsers: 10,
    activeLearners: null,
    newUsers: -5,
    startedLearners: null,
    lessonsCompleted: null,
    courseCompletionPct: null,
    xpEarned: null,
    certificatesIssued: null,
  },
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

/** Async server components are plain async functions: await the element, then render it. */
async function renderBlock(element: Promise<React.ReactElement>) {
  const resolved = await element
  await act(async () => {
    root.render(resolved)
  })
}

describe('overview blocks', () => {
  it('KPI block passes the range to its loader and renders the other 7 cards without waiting for the started learners', async () => {
    loaders.loadDashboardKpis.mockResolvedValue({ range: RESOLVED_RANGE, kpis: KPIS, failed: false })
    // The started-learners loader never settles: the rest of the grid must still paint.
    loaders.loadDashboardStartedLearners.mockReturnValue(new Promise(() => {}))
    await renderBlock(OverviewKpis(RANGE))

    expect(loaders.loadDashboardKpis).toHaveBeenCalledWith('7d', null, null)
    expect(container.textContent).toContain('All users')
    expect(container.textContent).toContain((1234).toLocaleString())
    expect(container.textContent).toContain('+10%')
    expect(container.textContent).toContain('Certificates issued')
    expect(container.querySelector('[role="alert"]')).toBeNull()
    // The card's slot holds a card-sized skeleton until its own loader resolves.
    expect(container.querySelector('[aria-label="Loading started learners"]')).not.toBeNull()
    expect(container.textContent).not.toContain('Started learning')
  })

  it('starts the started-learners load before the other KPIs resolve, and only once', async () => {
    let resolveKpis!: (value: unknown) => void
    loaders.loadDashboardKpis.mockReturnValue(new Promise((resolve) => (resolveKpis = resolve)))
    loaders.loadDashboardStartedLearners.mockReturnValue(new Promise(() => {}))
    const block = OverviewKpis(RANGE)

    // Still waiting on the KPIs: this load is already running alongside them.
    expect(loaders.loadDashboardStartedLearners).toHaveBeenCalledWith('7d', null, null)

    resolveKpis({ range: RESOLVED_RANGE, kpis: KPIS, failed: false })
    await renderBlock(block)
    // The card awaits the promise it was handed instead of loading again.
    expect(loaders.loadDashboardStartedLearners).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[aria-label="Loading started learners"]')).not.toBeNull()
  })

  it('started-learners card uses a load handed to it, keeping its failed state', async () => {
    await renderBlock(
      OverviewStartedLearnersKpi({
        ...RANGE,
        slice: Promise.resolve({ startedLearners: 77, startedLearnersTrend: null, failed: false }),
      })
    )
    expect(loaders.loadDashboardStartedLearners).not.toHaveBeenCalled()
    expect(container.textContent).toContain('77')

    await renderBlock(
      OverviewStartedLearnersKpi({
        ...RANGE,
        slice: Promise.resolve({ startedLearners: 0, startedLearnersTrend: null, failed: true }),
      })
    )
    expect(container.textContent).toContain('Unavailable')
  })

  it('started-learners card renders its own slice, and says so when it failed', async () => {
    loaders.loadDashboardStartedLearners.mockResolvedValue({ startedLearners: 4321, startedLearnersTrend: 25, failed: false })
    await renderBlock(OverviewStartedLearnersKpi(RANGE))

    expect(loaders.loadDashboardStartedLearners).toHaveBeenCalledWith('7d', null, null)
    expect(container.textContent).toContain('Started learning')
    expect(container.textContent).toContain((4321).toLocaleString())
    expect(container.textContent).toContain('+25%')

    loaders.loadDashboardStartedLearners.mockResolvedValue({ startedLearners: 0, startedLearnersTrend: null, failed: true })
    await renderBlock(OverviewStartedLearnersKpi(RANGE))
    expect(container.textContent).toContain('Unavailable')
    expect(container.textContent).not.toMatch(/Started learning\s*0/)
  })

  it('says which days the numbers cover and which days they are compared with', async () => {
    loaders.loadDashboardKpis.mockResolvedValue({ range: RESOLVED_RANGE, kpis: KPIS, failed: false })
    loaders.loadDashboardStartedLearners.mockReturnValue(new Promise(() => {}))
    await renderBlock(OverviewKpis(RANGE))

    expect(container.textContent).toContain(
      '14 Dec to 20 Dec so far, compared with 7 Dec to 13 Dec up to the same time of day.'
    )
    expect(container.textContent).toContain('Earned XP, last 7 days')
  })

  it('shows no number at all when the KPIs failed, because the loader falls back to zeros', async () => {
    const zeros = { ...KPIS, totalUsers: 0, activeLearners: 0, newUsers: 0, lessonsCompleted: 0, courseCompletionPct: 0, xpEarned: 0, certificatesIssued: 0 }
    loaders.loadDashboardKpis.mockResolvedValue({ range: RESOLVED_RANGE, kpis: zeros, failed: true })
    loaders.loadDashboardStartedLearners.mockReturnValue(new Promise(() => {}))
    await renderBlock(OverviewKpis(RANGE))

    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/Key metrics could not be loaded/)
    expect(container.textContent?.match(/Unavailable/g)).toHaveLength(7)
    expect(container.textContent).not.toContain('0%')
  })

  it.each([
    ['attention', () => OverviewAttention(), 'loadDashboardAttention', { attention: [{}, {}] }],
    ['funnel', () => OverviewFunnel(), 'loadDashboardFunnel', { funnel: [{}, {}] }],
    ['recent', () => OverviewRecentActivity(), 'loadDashboardRecentActivity', { recentActivity: [{}, {}] }],
    ['snapshot', () => OverviewSystemSnapshot(), 'loadDashboardSystemSnapshot', { systemSnapshot: [{}, {}] }],
  ] as const)('%s block renders its slice and passes a failure on', async (testId, block, loader, slice) => {
    const stubEl = () => container.querySelector(`[data-testid="${testId}"]`)
    loaders[loader].mockResolvedValue({ ...slice, failed: false })
    await renderBlock(block())
    expect(stubEl()?.getAttribute('data-count')).toBe('2')
    expect(stubEl()?.getAttribute('data-failed')).toBe('false')
    expect(container.querySelector('[role="alert"]')).toBeNull()

    loaders[loader].mockResolvedValue({ ...slice, failed: true })
    await renderBlock(block())
    expect(stubEl()?.getAttribute('data-failed')).toBe('true')
  })

  it('charts block uses the lazy chart wrappers with the loaded series', async () => {
    loaders.loadDashboardSeries.mockResolvedValue({ series: [{}, {}, {}], failed: false })
    await renderBlock(OverviewCharts(RANGE))

    expect(loaders.loadDashboardSeries).toHaveBeenCalledWith('7d', null, null)
    expect(container.querySelector('[data-testid="learner-chart"]')?.getAttribute('data-count')).toBe('3')
    expect(container.querySelector('[data-testid="learning-chart"]')?.getAttribute('data-count')).toBe('3')
  })

  it('charts block says the charts failed instead of drawing empty ones', async () => {
    loaders.loadDashboardSeries.mockResolvedValue({ series: [], failed: true })
    await renderBlock(OverviewCharts(RANGE))

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded')
    expect(container.querySelector('[data-testid="learner-chart"]')).toBeNull()
  })
})

describe('overview page wiring', () => {
  const pageSource = fs.readFileSync(path.resolve(__dirname, '../../app/admin/(console)/page.tsx'), 'utf8')

  it('no longer awaits the single getDashboardData call or imports recharts directly', () => {
    expect(pageSource).not.toMatch(/getDashboardData/)
    expect(pageSource).not.toMatch(/from '@\/components\/admin\/AdminLearnerActivityChart'/)
    expect(pageSource).not.toMatch(/from '@\/components\/admin\/AdminLearningActivityChart'/)
  })

  it('wraps every block in its own Suspense, with the system snapshot last', () => {
    const blocks = [
      'OverviewAttention',
      'OverviewNorthStarTile',
      'OverviewKpis',
      'OverviewCharts',
      'OverviewFunnel',
      'OverviewRecentActivity',
      'OverviewSystemSnapshot',
    ]
    const positions = blocks.map((name) => pageSource.indexOf(`<${name} `))
    positions.forEach((pos) => expect(pos).toBeGreaterThan(0))
    expect(Math.max(...positions)).toBe(positions[positions.length - 1])
    expect(pageSource.match(/<Suspense\b/g)?.length).toBe(blocks.length + 1) // + the range selector
  })
})

describe('AdminDashboardRefreshButton', () => {
  it('clears every cache the dashboard reads, then refreshes the router', async () => {
    apiPost.mockResolvedValue({ ok: true, data: { revalidated: true }, status: 200 })
    await act(async () => {
      root.render(<AdminDashboardRefreshButton />)
    })
    const button = container.querySelector('button')!

    await act(async () => {
      button.click()
    })

    // "Needs attention" and the system status come from the shell's cache, not the dashboard's.
    expect(apiPost.mock.calls).toEqual([
      ['/api/admin/cache/revalidate', { tag: 'admin-dashboard' }],
      ['/api/admin/cache/revalidate', { tag: 'admin-shell' }],
    ])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(apiPost.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0])
    // Not `disabled`: that would drop keyboard focus from the button that was just pressed.
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await act(async () => {
      button.click()
    })
    expect(apiPost).toHaveBeenCalledTimes(2) // the first press only
    expect(container.querySelector('svg')?.getAttribute('class')).toContain('animate-spin')
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Refreshing')
    expect(toast).not.toHaveBeenCalled()
  })

  it('announces "Updated" once a clean refresh has finished', async () => {
    vi.useFakeTimers()
    try {
      apiPost.mockResolvedValue({ ok: true, data: { revalidated: true }, status: 200 })
      await act(async () => {
        root.render(<AdminDashboardRefreshButton />)
      })
      const status = () => container.querySelector('[role="status"]')
      expect(status()?.className).toContain('sr-only')
      expect(status()?.textContent).toBe('')

      await act(async () => {
        container.querySelector('button')!.click()
      })
      await act(async () => {
        vi.advanceTimersByTime(700)
      })
      expect(status()?.textContent).toBe('Updated')
      expect(container.querySelector('button')!.disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    [429, 'rate_limited', /Too many refreshes/],
    [500, 'internal_error', /could not be refreshed/],
  ])('shows an error toast and announces the failure on a %i', async (status, code, message) => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      apiPost.mockResolvedValue({ ok: false, error: { kind: 'http', code, message: 'x', status } })
      await act(async () => {
        root.render(<AdminDashboardRefreshButton />)
      })
      await act(async () => {
        container.querySelector('button')!.click()
      })
      expect(toast).toHaveBeenCalledTimes(1)
      expect(toast).toHaveBeenCalledWith(expect.stringMatching(message), 'error')
      // The page still refreshes, showing whatever the cache holds.
      expect(refresh).toHaveBeenCalledTimes(1)

      await act(async () => {
        vi.advanceTimersByTime(700)
      })
      const announced = container.querySelector('[role="status"]')?.textContent ?? ''
      expect(announced).toMatch(message)
      expect(announced).not.toBe('Updated')
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('still refreshes when the revalidate call fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    apiPost.mockResolvedValue({ ok: false, error: { kind: 'http', code: 'forbidden', message: 'x', status: 403 } })
    await act(async () => {
      root.render(<AdminDashboardRefreshButton />)
    })
    await act(async () => {
      container.querySelector('button')!.click()
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
