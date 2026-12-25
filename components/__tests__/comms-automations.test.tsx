/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render, wait } from './helpers/dom'
import { ok, pageText, refused } from './helpers/comms'

// The switches show only what the server confirmed, and nothing at all when the settings could
// not be read. A run reports what really happened.

const api = vi.hoisted(() => ({ apiPost: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))
vi.mock('server-only', () => ({}))

import { AdminEmailAutomationsView } from '@/components/admin/communications/AdminEmailAutomationsView'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { EmailBudget } from '@/lib/admin/email-budget'
import type { EmailAutomationsState } from '@/lib/notifications/automations/types'

const ROUTE = '/api/admin/emails/automations'

const state = (over: Partial<EmailAutomationsState> = {}, isReminderOn = true): EmailAutomationsState => ({
  globalPause: false,
  dailyLimit: 300,
  dailySentCount: 0,
  resendOutboundCount: 0,
  automations: [
    { key: 'learning.daily_reminder', name: '', description: '', category: 'Scheduled', isCritical: false, enabled: isReminderOn },
    { key: 'auth.password_reset', name: '', description: '', category: 'Transactional', isCritical: true, enabled: true },
    { key: 'achievement.badge_earned', name: '', description: '', category: 'System', isCritical: false, enabled: true },
  ],
  digestSchedules: {
    weeklyRecap: { enabled: true, dayOfWeek: 1, hourUtc: 3 },
    dailyReminder: { enabled: isReminderOn, hourUtc: 3 },
  },
  ...over,
})

const show = (automations: EmailAutomationsState, budget: EmailBudget | null = null) =>
  render(
    <AdminToastProvider>
      <AdminEmailAutomationsView
        automations={automations}
        jobs={null}
        activity={{ 'achievement.badge_earned': { delivered: 12, lastAt: '2026-12-22T06:00:00.000Z' } }}
        metrics={null}
        budget={budget}
      />
    </AdminToastProvider>
  )

const toggle = (name: string) => one<HTMLButtonElement>(`[role=switch][aria-label="${name}"]`)

beforeEach(() => api.apiPost.mockReset())
afterEach(cleanup)

describe('AdminEmailAutomationsView', () => {
  it('claims nothing and switches nothing when the settings could not be read', async () => {
    await show(state({ settingsFailed: true }))
    expect(toggle('Badge earned').disabled).toBe(true)
    expect(toggle('Badge earned').getAttribute('aria-checked')).toBe('false')
    expect(pageText()).toContain('Unknown')
    expect(button('Run the daily reminder now').disabled).toBe(true)
  })

  it('shows the room left today', async () => {
    const day = { date: '2026-12-25', regular: 120, important: 9, room: 271, isLow: false }
    await show(state(), { days: [day], regularPerDay: 350, reserve: 50, perDay: 400, resendThisMonth: 410, resendPerMonth: 3000 })
    expect(pageText()).toContain('120 of 350 regular emails sent today')
    expect(pageText()).toContain('410 of 3,000 sent with Resend this month')
    expect(pageText()).toContain('271 sends are still free')
  })

  it('says so when the room left could not be read', async () => {
    await show(state())
    expect(pageText()).toContain('Today’s numbers could not be read')
    expect(pageText()).not.toContain('0 of')
  })

  it('gives emails for signing in no switch', async () => {
    await show(state())
    expect(document.querySelector('[role=switch][aria-label="Password reset"]')).toBeNull()
    expect(pageText()).toContain('Always on')
  })

  it('says what each email did, and does not turn an unread number into a zero', async () => {
    await show(state())
    expect(pageText()).toContain('12 delivered in the last 30 days')
    expect(pageText()).toContain('The last 30 days could not be counted.')
  })

  it('keeps the switch where it was when saving fails', async () => {
    api.apiPost.mockResolvedValue(refused('NOT_SAVED', 'The change was not saved.'))
    await show(state())
    await click(toggle('Badge earned'))
    await wait()
    expect(toggle('Badge earned').getAttribute('aria-checked')).toBe('true')
    expect(all('[role=alert]').map((el) => el.textContent).join()).toContain('The change was not saved.')
  })

  it('switches on both settings of a digest, because either one stops it', async () => {
    const on = state()
    // The email itself is on. Only its schedule is off.
    const stopped = { ...on, digestSchedules: state({}, false).digestSchedules }
    api.apiPost.mockImplementation(async (url: string) =>
      url === ROUTE ? ok({ state: stopped }) : ok({ schedules: on.digestSchedules })
    )
    await show(stopped)
    expect(toggle('Daily reminder').getAttribute('aria-checked')).toBe('false')
    await click(toggle('Daily reminder'))
    await wait()
    expect(api.apiPost.mock.calls.map(([url, body]) => [url, body])).toEqual([
      [ROUTE, { settingKey: 'toggle', payload: { automationKey: 'learning.daily_reminder', enabled: true } }],
      [`${ROUTE}/schedule`, { dailyReminder: { enabled: true } }],
    ])
    expect(toggle('Daily reminder').getAttribute('aria-checked')).toBe('true')
  })

  it('says that a pause drops waiting emails before it is confirmed', async () => {
    await show(state())
    await click(button('Pause all optional email'))
    expect(pageText()).toContain('dropped when their turn comes, not kept for later')
    expect(api.apiPost).not.toHaveBeenCalled()
  })

  it('keeps the question open with the reason when a run did not happen', async () => {
    api.apiPost.mockResolvedValue(refused('RUN_FAILED', 'The daily reminder did not run.'))
    await show(state())
    await click(button('Run the daily reminder now'))
    await click(button('Run now'))
    await wait()
    expect(pageText()).toContain('The daily reminder did not run.')
    expect(pageText()).toContain('Run the daily reminder now?')
  })
})
