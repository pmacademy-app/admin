/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render, type } from './helpers/dom'

const nav = vi.hoisted(() => ({ query: '', push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
const services = vi.hoisted(() => ({ getLeaderboardData: vi.fn(), getCertificates: vi.fn(), getCertificateDetail: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: nav.refresh }),
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/admin/list',
}))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/lib/admin/leaderboard-admin-service', () => ({
  LeaderboardAdminService: { getLeaderboardData: services.getLeaderboardData },
}))
vi.mock('@/lib/admin/achievements-service', () => ({
  AchievementsService: { getCertificates: services.getCertificates, getCertificateDetail: services.getCertificateDetail },
}))

import AdminCertificatesPage from '@/app/admin/(console)/achievements/certificates/page'
import AdminLeaderboardPage from '@/app/admin/(console)/leaderboard/page'
import { AchievementsWorkspace } from '@/components/admin/achievements/AchievementsWorkspace'
import { AdminLeaderboardView } from '@/components/admin/achievements/AdminLeaderboardView'
import { BadgesWorkspace } from '@/components/admin/achievements/BadgesWorkspace'
import { CertificatesWorkspace } from '@/components/admin/achievements/CertificatesWorkspace'
import { parseWeek, weekOptions, weekSpan } from '@/components/admin/achievements/leaderboard-weeks'
import { BADGE_DEFINITIONS } from '@/config/badges'
import type { AdminCertificateRow } from '@/lib/admin/achievements-aggregation'
import type { AdminBadgeDetail, AdminCertificateDetail } from '@/lib/admin/achievements-service'
import type { AdminLeaderboardData, AdminLeaderboardUser } from '@/lib/admin/leaderboard-admin-service'

const text = () => document.body.textContent ?? ''
const paramsOf = (method: typeof nav.push) =>
  Object.fromEntries(new URLSearchParams(String(method.mock.calls.at(-1)?.[0]).split('?')[1]))

const choose = (label: string, value: string) =>
  act(async () => {
    const select = one<HTMLSelectElement>(`select[aria-label="${label}"]`)
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })

beforeEach(() => {
  nav.query = ''
  vi.resetAllMocks()
})
afterEach(async () => {
  await cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('achievements overview', () => {
  it('does not show zero for numbers that could not be read', async () => {
    const kpis = { badgesDefined: 12, badgesAwarded: 0, certificatesIssued: 0, certificatesThisMonth: 0, pendingCapstones: 0 }
    await render(<AchievementsWorkspace kpis={kpis} loadFailed />)
    expect(text()).toContain('Badges12')
    expect(text().match(/Unavailable/g)).toHaveLength(3)
    expect(text()).toContain('could not be loaded')
  })
})

describe('badges', () => {
  const [first, second] = BADGE_DEFINITIONS
  const badges = [
    { ...first, awardCount: 3 },
    { ...second, awardCount: 0 },
  ]
  const kpis = { totalBadges: 2, totalAwards: 3, mostAwarded: { name: first.name, count: 3 } }
  const closed = { key: null, badge: null }
  const detail = (over: Partial<AdminBadgeDetail> = {}): AdminBadgeDetail => ({
    ...first,
    awardCount: 3,
    failed: false,
    earners: [{ userId: 'u1', learnerName: 'Ada', earnedAt: '2026-12-01T00:00:00Z' }],
    ...over,
  })

  it('says the badges could not be loaded, not that none match', async () => {
    await render(
      <BadgesWorkspace
        badges={[]}
        kpis={{ totalBadges: 0, totalAwards: 0, mostAwarded: null }}
        loadFailed
        opened={closed}
      />
    )
    expect(one('[role="alert"]').textContent).toContain('The badges could not be loaded')
    expect(text()).not.toContain('No badge matches')
    expect(text().match(/Unavailable/g)).toHaveLength(3)
  })

  it('searches without a history entry per word, and filters with one', async () => {
    vi.useFakeTimers()
    await render(<BadgesWorkspace badges={badges} kpis={kpis} loadFailed={false} opened={closed} />)
    await type(one<HTMLInputElement>('input[aria-label="Search badges"]'), 'first')
    await act(async () => vi.advanceTimersByTime(400))
    expect(paramsOf(nav.replace)).toEqual({ search: 'first' })
    expect(nav.push).not.toHaveBeenCalled()

    await choose('Category', 'learning')
    expect(paramsOf(nav.push)).toEqual({ category: 'learning' })
    await choose('Sort by', 'name-asc')
    expect(paramsOf(nav.push)).toEqual({ sort: 'name', sortDir: 'asc' })
  })

  it('opens a badge and lists who earned it', async () => {
    nav.query = `badge=${first.key}`
    await render(<BadgesWorkspace badges={badges} kpis={kpis} loadFailed={false} opened={{ key: first.key, badge: detail() }} />)
    const drawer = one('[role="dialog"]')
    expect(drawer.textContent).toContain('Earned by3 people')
    expect(drawer.textContent).toContain('The newest 1 of 3')
    expect(one('[role="dialog"] li a').getAttribute('href')).toBe('/admin/users?userId=u1')
  })

  it('says who earned it could not be loaded, without a count of zero', async () => {
    nav.query = `badge=${first.key}`
    const opened = { key: first.key, badge: detail({ failed: true, awardCount: 0, earners: [] }) }
    await render(<BadgesWorkspace badges={badges} kpis={kpis} loadFailed={false} opened={opened} />)
    expect(one('[role="dialog"] [role="alert"]').textContent).toContain('could not be loaded')
    expect(one('[role="dialog"]').textContent).not.toContain('Nobody yet')
  })

  it('shows that a badge is loading while the server still has the old answer', async () => {
    nav.query = `badge=${second.key}`
    await render(<BadgesWorkspace badges={badges} kpis={kpis} loadFailed={false} opened={{ key: first.key, badge: detail() }} />)
    expect(one('[role="dialog"] [role="status"]').getAttribute('aria-label')).toBe('Loading the badge')
    expect(one('[role="dialog"]').textContent).not.toContain('Ada')
  })
})

describe('certificates', () => {
  const certificate = (id: string, over: Partial<AdminCertificateRow> = {}): AdminCertificateRow => ({
    id,
    code: `PRD-${id}`,
    type: 'module',
    learnerName: `Learner ${id}`,
    userId: `u-${id}`,
    issuedAt: '2026-12-01T00:00:00Z',
    lessonsCompleted: 10,
    modulesCompleted: 1,
    careerTitle: 'Junior PM',
    isTest: false,
    ...over,
  })
  const kpis = { totalIssued: 1, issuedThisMonth: 1, recentlyIssued: 1, distinctTypes: 1 }
  const show = (over: Partial<React.ComponentProps<typeof CertificatesWorkspace>> = {}) =>
    render(
      <CertificatesWorkspace
        certificates={[certificate('1'), certificate('2', { isTest: true, type: 'full_curriculum' })]}
        total={2}
        kpis={kpis}
        loadFailed={false}
        page={1}
        pageSize={25}
        opened={{ id: null, certificate: null, failed: false }}
        {...over}
      />
    )

  it('marks test certificates and says they are not in the total', async () => {
    await show()
    const rows = all('tbody tr').map((row) => row.textContent)
    expect(rows[0]).toContain('Module')
    expect(rows[0]).not.toContain('Test')
    expect(rows[1]).toContain('Full courseTest')
    expect(text()).toContain('without test certificates')
    expect(text()).not.toMatch(/module_completion|full_curriculum/)
  })

  it('opens a certificate from the row, and the public page from its link', async () => {
    await show()
    await click(one('tbody tr'))
    expect(paramsOf(nav.push)).toEqual({ cert: '1' })
    expect(one<HTMLAnchorElement>('tbody a').getAttribute('href')).toMatch(/^https?:\/\/.+\/verify\/PRD-1$/)
  })

  it('goes back to page 1 when the type changes', async () => {
    nav.query = 'page=3&search=ada'
    await show({ page: 3, total: 60 })
    await click(button('Module'))
    expect(paramsOf(nav.push)).toEqual({ search: 'ada', type: 'module_completion' })
  })

  it('tells a failed list from an empty one', async () => {
    await show({ certificates: [], total: 0, loadFailed: true })
    expect(one('[role="alert"]').textContent).toContain('The certificates could not be loaded')
    expect(text()).not.toContain('No certificates yet')
  })

  it('tells a certificate that failed to load from one that is gone', async () => {
    nav.query = 'cert=1'
    await show({ opened: { id: '1', certificate: null, failed: true } })
    expect(one('[role="dialog"]').textContent).toContain('could not be loaded')
    await show({ opened: { id: '1', certificate: null, failed: false } })
    expect(one('[role="dialog"]').textContent).toContain('no longer exists')
  })

  it('warns in the drawer that a test certificate is one', async () => {
    nav.query = 'cert=2'
    const detail: AdminCertificateDetail = {
      ...certificate('2', { isTest: true }),
      level: 2,
      totalXp: 300,
      verificationUrl: 'https://example.test/verify/PRD-2',
    }
    await show({ opened: { id: '2', certificate: detail, failed: false } })
    expect(one('[role="dialog"]').textContent).toContain('This is a test certificate')
  })

  it('keeps the list when the open certificate cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    services.getCertificates.mockResolvedValue({ certificates: [], total: 0, kpis, failed: false })
    services.getCertificateDetail.mockRejectedValue(new Error('down'))
    const element = await AdminCertificatesPage({ searchParams: Promise.resolve({ cert: '1' }) })
    expect(element.props.opened).toEqual({ id: '1', certificate: null, failed: true })
    expect(element.props.loadFailed).toBe(false)
  })
})

describe('leaderboard weeks', () => {
  it('reads the Monday of any past day, and this week for everything else', () => {
    expect(parseWeek('2026-12-17', '2026-12-21')).toBe('2026-12-14')
    expect(parseWeek('2026-12-28', '2026-12-21')).toBe('2026-12-21')
    expect(parseWeek('2026-13-45', '2026-12-21')).toBe('2026-12-21')
    expect(parseWeek("2026-12-14'--", '2026-12-21')).toBe('2026-12-21')
    expect(parseWeek(undefined, '2026-12-21')).toBe('2026-12-21')
  })

  it('names a week by its days', () => {
    expect(weekSpan('2026-12-21')).toBe('21 to 27 Dec 2026')
    expect(weekSpan('2026-11-30')).toBe('30 Nov to 6 Dec 2026')
    expect(weekSpan('2026-12-28')).toBe('28 Dec 2026 to 3 Jan 2027')
  })

  it('lists the last twelve weeks, and an older one that is open', () => {
    const options = weekOptions('2026-12-21', '2026-12-21')
    expect(options).toHaveLength(12)
    expect(options[0]).toEqual({ value: '2026-12-21', label: 'This week, 21 to 27 Dec 2026' })
    expect(options[1].value).toBe('2026-12-14')
    expect(weekOptions('2026-12-21', '2026-01-05').at(-1)?.value).toBe('2026-01-05')
  })
})

describe('leaderboard', () => {
  const entry = (id: string, over: Partial<AdminLeaderboardUser> = {}): AdminLeaderboardUser => ({
    userId: id,
    username: id,
    name: `Learner ${id}`,
    avatarUrl: null,
    email: `${id}@example.test`,
    level: 3,
    levelTitle: 'PM',
    tier: 'Silver',
    daysStudied: 2,
    lessonsCompleted: 4,
    xpEarned: 120,
    currentStreak: 0,
    totalXp: 800,
    rank: 1,
    positionChange: 0,
    isCurrentUser: false,
    isOptedIn: true,
    isAnomaly: false,
    anomalyReason: null,
    ...over,
  })
  const board = (over: Partial<AdminLeaderboardData> = {}): AdminLeaderboardData => ({
    failed: false,
    weekStart: '2026-12-21',
    totalLearners: 120,
    activeLearners: 30,
    optedInLearners: 118,
    totalWeeklyXp: 4000,
    anomalyCount: 1,
    total: 120,
    page: 1,
    pageSize: 50,
    totalPages: 3,
    entries: [entry('a'), entry('b', { rank: null, isOptedIn: false })],
    ...over,
  })
  const show = (over: Partial<AdminLeaderboardData> = {}) =>
    render(<AdminLeaderboardView data={board(over)} thisWeek="2026-12-21" />)

  it('says why a score is unusual and who is hidden, in the row', async () => {
    await show({
      entries: [
        entry('a', { isAnomaly: true, anomalyReason: 'High XP without any study day' }),
        entry('b', { rank: null, isOptedIn: false }),
      ],
    })
    const rows = all('tbody tr').map((row) => row.textContent)
    expect(rows[0]).toContain('High XP without any study day')
    expect(rows[1]).toContain('Hidden')
    expect(rows[1]).not.toContain('High XP')
  })

  it('keeps the week in the address, and this week leaves none', async () => {
    nav.query = 'page=2&tier=Gold'
    await show()
    await choose('Week', '2026-12-14')
    expect(paramsOf(nav.push)).toEqual({ tier: 'Gold', week: '2026-12-14' })

    nav.query = 'week=2026-12-14'
    await show({ weekStart: '2026-12-14' })
    expect(one<HTMLSelectElement>('select[aria-label="Week"]').value).toBe('2026-12-14')
    expect(text()).toContain('as of today, not of that week')
    await choose('Week', '2026-12-21')
    expect(paramsOf(nav.push)).toEqual({})
  })

  it('names the hour a week starts in India time', async () => {
    await show()
    expect(text()).toContain('A week starts on Monday at 5:30 AM, India time.')
  })

  it('pages through the board and keeps the filters', async () => {
    nav.query = 'search=le&anomalies=1'
    await show()
    await click(button('Page 2'))
    expect(paramsOf(nav.push)).toEqual({ search: 'le', anomalies: '1', page: '2' })
  })

  it('shows an error and no numbers when the board could not be read', async () => {
    await show({ failed: true, entries: [], total: 0, totalPages: 1 })
    expect(one('[role="alert"]').textContent).toContain('The leaderboard could not be loaded')
    expect(text().match(/Unavailable/g)).toHaveLength(4)
    // The filters stay, so another week can still be tried.
    expect(one('select[aria-label="Week"]')).toBeTruthy()
  })

  it('asks the server for a valid week only', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z'), toFake: ['Date'] })
    services.getLeaderboardData.mockResolvedValue(board())
    await AdminLeaderboardPage({ searchParams: Promise.resolve({ week: '2026-12-10', page: '2', tier: 'Gold' }) })
    expect(services.getLeaderboardData).toHaveBeenLastCalledWith({
      weekStart: '2026-12-07',
      search: undefined,
      tier: 'Gold',
      anomaliesOnly: false,
      page: 2,
    })
    await AdminLeaderboardPage({ searchParams: Promise.resolve({ week: 'soon', page: 'x' }) })
    expect(services.getLeaderboardData.mock.lastCall?.[0]).toMatchObject({ weekStart: '2026-12-21', page: 1 })
  })
})
