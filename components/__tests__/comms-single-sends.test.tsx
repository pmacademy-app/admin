/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, render, type, wait } from './helpers/dom'
import { buttonIn, choose, field, hasButton, ok, pageText, refused, rowOf } from './helpers/comms'

// One email to one learner, retries from the queue, and in-app notes.

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiPatch: vi.fn(), apiDelete: vi.fn(), apiGet: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminEmailDashboard } from '@/components/admin/communications/AdminEmailDashboard'
import { AdminInAppNotificationView } from '@/components/admin/communications/AdminInAppNotificationView'
import { AdminQueueView } from '@/components/admin/communications/AdminQueueView'
import { SendProductionEmailModal } from '@/components/admin/communications/SendProductionEmailModal'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminEmailHistoryItem } from '@/lib/admin/communications-service'
import type { InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'

const NOW = '2026-12-23T06:00:00.000Z'
const COUNTS = {
  pending: 0,
  retrying: 0,
  processing: 0,
  overdue: 0,
  delivered24h: 0,
  failed24h: 0,
  oldestPendingCreatedAt: null,
  allTime: { total: 0, delivered: 0, failed: 0, deadLetter: 0, suppressed: 0, skipped: 0 },
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/communications')
  for (const mock of Object.values(api)) mock.mockReset().mockResolvedValue(ok({ message: 'Done.' }))
})
afterEach(cleanup)

describe('SendProductionEmailModal', () => {
  const learner = { id: 'u1', name: 'Asha', email: 'asha@example.test' }
  const open = () => render(<SendProductionEmailModal isOpen onClose={() => {}} targetUser={learner} />)

  it('leaves repeats to the server: no idempotency key, and a retry is a new request', async () => {
    api.apiPost.mockResolvedValue(refused('DUPLICATE', 'Asha got this email a moment ago.'))
    await open()
    await choose(field<HTMLSelectElement>('Email'), 'auth.welcome')
    await click(button('Send to Asha'))
    await wait()
    expect(api.apiPost).toHaveBeenCalledWith('/api/admin/emails/production-send', {
      targetUserId: 'u1',
      templateKey: 'auth.welcome',
    })
    expect(pageText()).toContain('Asha got this email a moment ago.')
    expect(hasButton('Send to Asha')).toBe(true)
  })

  it('asks for the values an email needs before it goes out', async () => {
    await open()
    await choose(field<HTMLSelectElement>('Email'), 'achievement.badge_earned')
    await click(button('Send to Asha'))
    expect(api.apiPost).not.toHaveBeenCalled()
    expect(pageText()).toContain('Fill this in. The learner sees it.')
  })
})

describe('AdminQueueView', () => {
  const email = (id: string, status: string, errorMessage: string | null = null, skippedReason: string | null = null) =>
    ({
      id,
      templateKey: 'auth.welcome',
      toEmail: `${id}@example.test`,
      toName: null,
      status,
      attemptCount: 1,
      maxAttempts: 3,
      errorMessage,
      skippedReason,
      createdAt: NOW,
      updatedAt: NOW,
    }) as AdminEmailHistoryItem

  const show = (metrics: Parameters<typeof AdminQueueView>[0]['metrics'] = null) =>
    render(
      <AdminToastProvider>
        <AdminQueueView
          metrics={metrics}
          status=""
          search=""
          history={{
            items: [email('bad', 'failed', 'HTTP 429'), email('worse', 'dead_letter'), email('out', 'skipped', null, 'opted_out'), email('late', 'skipped', null, 'global_pause_active')],
            total: 4,
            page: 1,
            pageSize: 25,
            totalPages: 1,
          } as Parameters<typeof AdminQueueView>[0]['history']}
        />
      </AdminToastProvider>
    )

  it('explains failures in words and hides Retry where the person said no', async () => {
    await show()
    expect(rowOf('bad@').textContent).toContain('Too many emails went out at once')
    buttonIn(rowOf('bad@'), 'Retry')
    buttonIn(rowOf('late@'), 'Retry')
    expect(rowOf('out@').textContent).toContain('This person turned these emails off')
    expect(rowOf('out@').textContent).not.toContain('Retry')
  })

  it('asks before it blocks an address, and offers it only for emails that failed', async () => {
    await show()
    expect(rowOf('late@').textContent).not.toContain('Never send')
    await click(button('Never send to bad@example.test again'))
    expect(api.apiPost).not.toHaveBeenCalled()
    expect(pageText()).toContain('Never send to bad@example.test again?')
    await click(button('Never send again'))
    await wait()
    expect(api.apiPost.mock.calls).toEqual([['/api/admin/emails/queue/block', { ids: ['bad'] }]])
    expect(document.activeElement?.tagName).toBe('INPUT')
  })

  it('blocks every ticked address at once', async () => {
    await show()
    await click(button('Select all 2 failed on this page'))
    await click(button('Never send to 2 selected'))
    await click(button('Never send again'))
    await wait()
    expect(api.apiPost.mock.lastCall).toEqual(['/api/admin/emails/queue/block', { ids: ['bad', 'worse'] }])
  })

  it('has one button that starts sending, and shows no zeros for numbers it could not read', async () => {
    await show()
    expect(all('button').filter((el) => el.textContent?.trim() === 'Process queue now')).toHaveLength(1)
    expect(pageText()).toContain('Unavailable')
  })

  it('does not say that nothing is waiting when it could not count', async () => {
    await show()
    expect(pageText()).not.toContain('Nothing is waiting')
    expect(pageText()).toContain('The number could not be read')
  })

  it('does not say that nothing is waiting while emails are being sent', async () => {
    await show({ ...COUNTS, processing: 3 })
    expect(pageText()).not.toContain('Nothing is waiting')
    await show(COUNTS)
    expect(pageText()).toContain('Nothing is waiting')
  })

  it('does not report a success when nothing went back into the queue', async () => {
    api.apiPost.mockResolvedValue(ok({ message: 'No emails went back.', retried: 0 }))
    await show()
    await click(button('Retry all failed'))
    await click(button('Retry failed emails'))
    await wait()
    const toast = all('p').find((el) => el.textContent === 'No emails went back.')
    expect(toast?.parentElement?.className).not.toContain('success')
  })
})

describe('AdminEmailDashboard', () => {
  const show = (metrics: Parameters<typeof AdminEmailDashboard>[0]['metrics']) =>
    render(
      <AdminToastProvider>
        <AdminEmailDashboard metrics={metrics} volume={[]} status="" search="" history={null} />
      </AdminToastProvider>
    )

  it('only says that emails go out when it knows that some are waiting', async () => {
    await show(null)
    expect(pageText()).not.toContain('Going out with the next run')
    expect(pageText()).toContain('The number could not be read')
    await show(COUNTS)
    expect(pageText()).not.toContain('Going out with the next run')
    expect(pageText()).toContain('Nothing is waiting')
    await show({ ...COUNTS, pending: 2 })
    expect(pageText()).toContain('Going out with the next run')
  })
})

describe('AdminInAppNotificationView', () => {
  const note = (over: Partial<InAppBroadcastItem>): InAppBroadcastItem => ({
    id: 'n1',
    title: 'Flow note',
    body: 'Hello',
    category: 'announcement',
    priority: 'medium',
    priorityNumber: 5,
    actionUrl: null,
    audience: 'all',
    targetUserId: null,
    targetCohortId: null,
    recipientFilters: {},
    status: 'draft',
    scheduledAt: null,
    sentAt: null,
    expiresAt: null,
    totalTargeted: 0,
    totalDelivered: 0,
    totalRead: 0,
    readRate: 0,
    createdBy: null,
    idempotencyKey: null,
    createdAt: NOW,
    updatedAt: '2026-12-23T05:00:00.000Z',
    ...over,
  })
  const show = (item: InAppBroadcastItem) =>
    render(
      <AdminToastProvider>
        <AdminInAppNotificationView
          status=""
          search=""
          loadedAt={NOW}
          list={{
            broadcasts: [item],
            total: 1,
            page: 1,
            pageSize: 25,
            totalPages: 1,
            metrics: { totalCreated: 1, totalDelivered: 0, totalRead: 0, averageReadRate: 0, scheduledCount: 0, draftCount: 1 },
          }}
        />
      </AdminToastProvider>
    )

  it('confirms the exact number, typed above 50 people', async () => {
    api.apiPost.mockImplementation(async (url: string) =>
      url.endsWith('/recipient-count')
        ? ok({ count: 1301 })
        : ok({ status: 'completed', isComplete: true, targeted: 1301, delivered: 1290, skipped: 11, failed: 0, remaining: 0, notice: 'Done.' })
    )
    await show(note({}))
    await click(buttonIn(rowOf('Flow note'), 'Send now'))
    await wait()
    expect(button('Send to 1,301 people now').disabled).toBe(true)
    await type(field('Type 1301 to confirm'), '1301')
    await click(button('Send to 1,301 people now'))
    await wait()
    expect(api.apiPost).toHaveBeenLastCalledWith('/api/admin/notifications/in-app/n1/execute', {
      expectedCount: 1301,
      expectedUpdatedAt: '2026-12-23T05:00:00.000Z',
    })
    expect(pageText()).toContain('Delivered to 1,290 people')
  })

  it('has the keyboard on Cancel, also when it was counted before', async () => {
    api.apiPost.mockResolvedValue(ok({ count: 1301 }))
    await show(note({}))
    const openDialog = async () => {
      const opener = buttonIn(rowOf('Flow note'), 'Send now')
      opener.focus()
      await click(opener)
      await wait(40)
    }
    await openDialog()
    await click(button('Cancel'))
    await wait(20)

    await openDialog()
    expect(field('Type 1301 to confirm')).toBeTruthy()
    expect(document.activeElement).toBe(button('Cancel'))
  })

  describe('editing', () => {
    const saved = () => api.apiPatch.mock.calls.map(([, body]) => body as Record<string, unknown>)
    const edit = async (over: Partial<InAppBroadcastItem>) => {
      await show(note(over))
      await click(buttonIn(rowOf('Flow note'), 'Edit'))
      await type(field('Title'), 'My new title')
      await click(button('Save changes'))
      await wait()
    }

    it.each(['draft', 'scheduled', 'paused'] as const)(
      'does not write over the change of another admin (%s), and keeps what was typed',
      async (status) => {
        api.apiPatch.mockResolvedValue(refused('CONTENT_CHANGED', 'This notification changed after you opened it.'))
        await edit({ status, scheduledAt: status === 'draft' ? null : '2027-01-05T06:00:00.000Z' })
        expect(saved()).toEqual([
          expect.objectContaining({ title: 'My new title', expectedUpdatedAt: '2026-12-23T05:00:00.000Z' }),
        ])
        expect(pageText()).toContain('This notification changed after you opened it.')
        expect(field('Title').value).toBe('My new title')
      }
    )

    // The first save changes `updatedAt`, so naming the old one would refuse the second save the server asks for.
    it.each([
      ['delivered', { status: 'completed', totalDelivered: 40 }],
      ['going out, nobody has it yet', { status: 'sending', totalTargeted: 40 }],
    ] as const)('can save a note again when the inboxes were not updated: %s', async (_name, over) => {
      api.apiPatch.mockResolvedValueOnce(refused('INBOX_NOT_UPDATED', 'Save it again in a minute.'))
      await edit(over)
      expect(pageText()).toContain('Save it again in a minute.')
      await click(button('Save changes'))
      await wait()
      expect(saved()).toHaveLength(2)
      for (const body of saved()) {
        expect(body.title).toBe('My new title')
        expect(body).not.toHaveProperty('expectedUpdatedAt')
      }
      expect(hasButton('Save changes')).toBe(false)
    })
  })

  it('offers to continue a note that stopped part way', async () => {
    await show(note({ status: 'sending', totalTargeted: 300, totalDelivered: 100 }))
    expect(rowOf('Flow note').textContent).toContain('Stopped part way')
    buttonIn(rowOf('Flow note'), 'Continue sending')
  })
})
