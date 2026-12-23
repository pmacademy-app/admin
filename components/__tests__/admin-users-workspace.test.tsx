/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render, type, wait } from './helpers/dom'

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }
let query = ''
const toast = vi.fn()
const apiPost = vi.fn()
const apiDelete = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/users',
  useSearchParams: () => new URLSearchParams(query),
}))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/components/admin/communications/SendProductionEmailModal', () => ({ SendProductionEmailModal: () => null }))
vi.mock('@/lib/api/client', () => ({
  apiPost: (...args: unknown[]) => apiPost(...args),
  apiDelete: (...args: unknown[]) => apiDelete(...args),
  apiPatch: vi.fn(),
}))

import { UsersWorkspace } from '@/components/admin/users/UsersWorkspace'
import type { SelectedUser } from '@/components/admin/users/UserDetailDrawer'
import type { AdminUserDetail, AdminUserListRow } from '@/lib/admin/types'

const row = (over: Partial<AdminUserListRow> = {}): AdminUserListRow => ({
  id: 'u1',
  email: 'ada@example.test',
  fullName: 'Ada Example',
  username: 'ada',
  role: 'Learner',
  isAdmin: false,
  isVerified: true,
  isEmailSuppressed: false,
  totalXp: 800,
  level: 3,
  streakDays: 0,
  hasPublicPortfolio: false,
  progressPct: 12,
  createdAt: '2026-10-01T00:00:00Z',
  lastActiveAt: null,
  ...over,
}) as AdminUserListRow

const detail = (over: Partial<AdminUserDetail> = {}): AdminUserDetail =>
  ({
    ...row(),
    lessonsCompleted: 3,
    capstonesSubmitted: 0,
    certificatesCount: 1,
    kpis: { level: 3, xp: 800, streakDays: 0, courseProgressPct: 12 },
    learning: {
      courseProgressPct: 12,
      lessonsCompleted: 3,
      lessonsTotal: 90,
      questionsAnswered: 0,
      quizAvgScore: null,
      flashcardsInReview: 0,
      modules: [{ slug: 'strategy', title: 'strategy', lessonsCompleted: 3, lessonsTotal: 10, completedPct: 30 }],
    },
    activity: [],
    achievements: {
      badges: [],
      certificates: [
        { id: 'c1', code: 'PRD-1', type: 'module', issuedAt: '2026-10-01T00:00:00Z', isTest: false },
        { id: 'c2', code: 'TEST-1', type: 'full_curriculum', issuedAt: '2026-10-01T00:00:00Z', isTest: true },
      ],
      capstone: null,
      capstones: [],
      portfolio: { hasPortfolio: false, url: null, isPublic: false },
    },
    communications: { emails: [], notifications: [], contacts: [] },
    account: {
      email: 'ada@example.test',
      verified: null,
      emailConfirmedAt: null,
      createdAt: '2026-10-01T00:00:00Z',
      lastActiveAt: null,
      role: 'Learner',
      isAdmin: false,
      goal: null,
      timezone: null,
      authProvider: null,
    },
    ...over,
  }) as AdminUserDetail

const NOBODY: SelectedUser = { userId: null, detail: null, failed: false, proof: null }

function view(over: Partial<React.ComponentProps<typeof UsersWorkspace>> = {}) {
  return (
    <UsersWorkspace
      users={[row()]}
      total={1}
      loadFailed={false}
      page={1}
      pageSize={25}
      kpis={{ totalUsers: 1301, activeLearners30d: 40, newSignups24h: null, avgCourseProgressPct: 9.4 }}
      selected={NOBODY}
      {...over}
    />
  )
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

const fieldLabelled = (label: string) => {
  const found = all<HTMLLabelElement>('label').find((el) => el.textContent?.trim() === label)
  return document.getElementById(found?.htmlFor ?? '') as HTMLSelectElement
}

beforeEach(() => {
  vi.clearAllMocks()
  query = ''
})
afterEach(cleanup)

describe('the user list and its address', () => {
  it('replaces the address while typing, so Back does not step through letters', async () => {
    query = 'role=learner&page=3'
    await render(view())
    await type(one<HTMLInputElement>('input[aria-label="Search users"]'), 'ada')
    await wait(300)

    expect(router.push).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledWith('/admin/users?role=learner&search=ada', { scroll: false })
  })

  it('pushes a filter and goes back to page 1', async () => {
    query = 'page=3'
    await render(view())
    await click(button('Filters'))
    await choose(fieldLabelled('Role'), 'admin')
    expect(router.push).toHaveBeenCalledWith('/admin/users?role=admin', { scroll: false })
  })

  it('names each filter, removes one by one and clears all of them', async () => {
    query = 'search=ada&minLevel=3&joinedFrom=2026-10-01&joinedTo=2026-10-31'
    await render(view())

    await click(button('Remove filter: Level 3 (PM) and up'))
    expect(router.push).toHaveBeenLastCalledWith(
      '/admin/users?search=ada&joinedFrom=2026-10-01&joinedTo=2026-10-31',
      { scroll: false }
    )
    await click(button('Remove filter: Joined 1 Oct 2026 to 31 Oct 2026'))
    await click(button('Clear all'))
    expect(router.push).toHaveBeenLastCalledWith('/admin/users?search=ada', { scroll: false })
  })

  it('still names a filter that only a link can set', async () => {
    query = 'marketingEmailOptIn=true'
    await render(view())
    expect(all('button').some((el) => el.getAttribute('aria-label')?.startsWith('Remove filter:'))).toBe(true)
  })
})

describe('stored values, in the words of the rest of the console', () => {
  const open = (over: Partial<AdminUserDetail>) =>
    render(view({ selected: { userId: 'u1', detail: detail(over), failed: false, proof: null } }))
  const section = (title: string) =>
    all('[role="dialog"] section').find((el) => el.querySelector('h2')?.textContent === title)?.textContent ?? ''

  beforeEach(() => {
    query = 'userId=u1'
  })

  it.each([
    ['become_pm', 'Become a PM'],
    // An older answer, one an admin added in the settings, and one in their own words.
    ['level_up', 'Level up'],
    ['ship-a-product', 'Ship a product'],
    ['Lead a 0-to-1 team. Soon', 'Lead a 0-to-1 team. Soon'],
  ])('shows the goal %s as “%s”', async (goal, shown) => {
    await open({ goal })
    expect(section('Goal')).toBe(`Goal${shown}`)
  })

  it('names a goal in the filters like in the drawer', async () => {
    query = 'goals=become_pm,level_up'
    await render(view())
    expect(button('Remove filter: Goal: Become a PM, Level up')).toBeTruthy()
  })

  it('names emails and messages like Communications does', async () => {
    const createdAt = '2026-10-01T00:00:00Z'
    const email = (id: string, templateKey: string, status: string) => ({ id, templateKey, status, createdAt })
    await open({
      communications: {
        emails: [
          email('e1', 'achievement.badge_earned', 'dead_letter'),
          email('e2', 'custom.launch_day', 'pending'),
          email('e3', 'auth.welcome', 'on_hold'),
        ],
        notifications: [],
        contacts: [
          { id: 'm1', subject: 'Help', category: 'general', status: 'in_progress', createdAt },
          { id: 'm2', subject: 'Hi', category: 'general', status: 'sent_back', createdAt },
        ],
      },
    })
    await click(button('Messages'))
    const emails = section('Emails to them')
    expect(emails).toContain('Gave up')
    expect(emails).toContain('Waiting')
    expect(emails).toContain('Launch day')
    expect(emails).toContain('On hold')
    expect(emails).not.toMatch(/Dead letter|Pending/)
    expect(section('Messages from them')).toContain('In progress')
    expect(section('Messages from them')).toContain('Sent back')
  })
})

describe('the user list', () => {
  it('counts what matches against everyone', async () => {
    await render(view({ total: 1301 }))
    expect(one('p[role="status"]').textContent).toBe('1,301 users')

    query = 'search=ada'
    await render(view({ total: 48 }))
    expect(one('p[role="status"]').textContent).toBe('48 of 1,301 users')
  })

  it('marks blocked email, names the level and does not celebrate a streak of zero', async () => {
    await render(view({ users: [row({ isEmailSuppressed: true })] }))
    const text = document.body.textContent ?? ''
    expect(text).toContain('Email blocked')
    expect(text).toContain('PM')
    expect(text).not.toMatch(/\b0 days/)
    expect(text).toContain('None')
  })

  it('links a portfolio only when it has an address', async () => {
    await render(view({ users: [row({ hasPublicPortfolio: true, username: null })] }))
    expect(all('a[href*="/p/"]')).toHaveLength(0)

    await render(view({ users: [row({ hasPublicPortfolio: true })] }))
    expect(all('a[href$="/p/ada"]').length).toBeGreaterThan(0)
  })

  it('shows an error and no count when the list could not be read', async () => {
    await render(view({ users: [], total: 0, loadFailed: true }))
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
    expect(all('p[role="status"]')).toHaveLength(0)
  })
})

describe('the user drawer', () => {
  const open = (over: Partial<SelectedUser>) => {
    query = 'userId=u1'
    return render(view({ selected: { userId: 'u1', detail: null, failed: false, proof: null, ...over } }))
  }
  const dialog = () => one('[role="dialog"]')

  it('says whether it is loading, failed or looking at nobody', async () => {
    query = 'userId=u1'
    await render(view())
    expect(dialog().textContent).toContain('Loading user')
    await cleanup()

    await open({ failed: true })
    expect(dialog().querySelector('[role="alert"] button')?.textContent).toBe('Try again')
    await cleanup()

    await open({})
    expect(dialog().textContent).toContain('No such person')
  })

  it('keeps the rest of the person on screen when only the portfolio details failed', async () => {
    await open({ detail: detail() })
    expect(dialog().textContent).toContain('Portfolio and Fellow details could not be loaded')
    expect(dialog().textContent).toContain('3 of 90 lessons')
  })

  it('marks a test certificate and leaves it out of the count', async () => {
    await open({ detail: detail() })
    await click(button('Achievements'))
    expect(dialog().textContent).toContain('1 certificate')
    expect(dialog().textContent).toContain('Test')
  })

  it('resets progress only after the address is typed, and shows a refusal in the dialog', async () => {
    apiPost.mockResolvedValue({ ok: false, error: { message: 'Too many attempts. Try again in 15 minutes.' } })
    await open({ detail: detail() })
    await click(button('Account'))
    await click(button('Reset progress'))

    const confirm = one<HTMLButtonElement>('[role="alertdialog"] button[type="submit"]')
    const address = one<HTMLInputElement>('[role="alertdialog"] input')
    await type(address, 'someone@else.test')
    expect(confirm.disabled).toBe(true)

    await type(address, 'ada@example.test')
    await click(confirm)
    expect(apiPost).toHaveBeenCalledWith('/api/admin/users/u1', {
      action: 'reset_progress',
      confirmEmail: 'ada@example.test',
    })
    expect(one('[role="alertdialog"]').textContent).toContain('Too many attempts')
    expect(toast).not.toHaveBeenCalled()
  })

  describe('after a module reset', () => {
    const resetStrategy = async () => {
      await click(all('button').find((el) => el.getAttribute('aria-label')?.startsWith('Reset '))!)
      await type(one<HTMLInputElement>('[role="alertdialog"] input'), 'ada@example.test')
      await click(one('[role="alertdialog"] button[type="submit"]'))
    }
    const withLessons = (lessonsCompleted: number) => {
      const user = detail()
      user.learning.modules[0].lessonsCompleted = lessonsCompleted
      return user
    }
    beforeEach(async () => {
      await open({ detail: detail() })
      await click(button('Learning'))
    })

    it('warns when the public pages can still show the old progress', async () => {
      apiPost.mockResolvedValue({ ok: true, data: { success: true, learnerCachePurged: false } })
      await resetStrategy()
      expect(toast.mock.lastCall?.[0]).toContain('was reset for ada@example.test')
      expect(toast.mock.lastCall?.[0]).toContain('up to an hour')
      expect(toast.mock.lastCall?.[1]).toBe('info')

      apiPost.mockResolvedValue({ ok: true, data: { success: true, learnerCachePurged: true } })
      await resetStrategy()
      expect(toast.mock.lastCall?.[0]).not.toContain('hour')
      expect(toast.mock.lastCall?.[1]).toBe('success')
    })

    it('says how far it got, and can run again', async () => {
      apiPost.mockResolvedValue({
        ok: false,
        error: {
          status: 500,
          code: 'RESET_INCOMPLETE',
          message: 'The reset stopped before it finished.',
          extra: { cleared: ['lesson progress', 'quiz attempts'], notCleared: ['capstones', 'badges'] },
        },
      })
      await resetStrategy()
      const text = one('[role="alertdialog"]').textContent
      expect(text).toContain('Reset: lesson progress, quiz attempts')
      expect(text).toContain('Not reset: capstones, badges')
      expect(text).toContain('It is safe to run it again.')
      expect(toast).not.toHaveBeenCalled()
      // Reading the person again now could take the message away.
      expect(router.refresh).not.toHaveBeenCalled()

      // Again from the same dialog, with the address still typed.
      await click(one('[role="alertdialog"] button[type="submit"]'))
      expect(apiPost).toHaveBeenCalledTimes(2)
      await click(button('Cancel'))
      expect(router.refresh).toHaveBeenCalledTimes(1)

      // Their lessons are gone, the rest is not: the button has to stay.
      await open({ detail: withLessons(0) })
      expect(dialog().textContent).toContain('The last reset did not finish.')
      apiPost.mockResolvedValue({ ok: true, data: { success: true, learnerCachePurged: true } })
      await resetStrategy()
      expect(router.refresh).toHaveBeenCalledTimes(2)
      expect(all('button').some((el) => el.getAttribute('aria-label')?.startsWith('Reset '))).toBe(false)
    })
  })

  it('does not claim that a reset clears XP or the streak', async () => {
    await open({ detail: detail() })
    await click(button('Account'))
    await click(button('Reset progress'))
    expect(one('[role="alertdialog"]').textContent).toContain('XP, level, streak and certificates stay')
  })

  it('closes after a delete, and does not offer to delete an admin', async () => {
    apiDelete.mockResolvedValue({ ok: true, data: { success: true } })
    await open({ detail: detail() })
    await click(button('Account'))
    await click(button('Delete account'))
    await type(one<HTMLInputElement>('[role="alertdialog"] input'), 'ada@example.test')
    await click(one('[role="alertdialog"] button[type="submit"]'))
    expect(apiDelete).toHaveBeenCalledWith('/api/admin/users/u1', { body: { confirmEmail: 'ada@example.test' } })
    expect(router.push).toHaveBeenCalledWith('/admin/users', { scroll: false })
    await cleanup()

    await open({ detail: detail({ isAdmin: true }) })
    await click(button('Account'))
    expect(button('Delete account').disabled).toBe(true)
  })

  it('has no developer tools outside development', async () => {
    await open({ detail: detail() })
    await click(button('Account'))
    expect(document.body.textContent).not.toContain('Test certificate')
  })
})
