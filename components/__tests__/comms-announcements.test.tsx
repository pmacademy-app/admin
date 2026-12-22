/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, cleanup, click, render, type, wait } from './helpers/dom'
import { buttonIn, field, ok, pageText, radio, rowOf } from './helpers/comms'

// The editor shows the announcement that was opened, times stay the times that were picked, and
// nobody is left thinking that a planned one goes live by itself.

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiDelete: vi.fn(), apiPatch: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminAnnouncementsView } from '@/components/admin/communications/AdminAnnouncementsView'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import { toDateTimeLocalValue } from '@/lib/admin/format'

const NOW = '2026-12-23T06:00:00.000Z'
const NOTICE = 'Announcements do not go live by themselves.'

const announcement = (over: Partial<SystemAnnouncementItem>): SystemAnnouncementItem => ({
  id: 'a1',
  title: 'First',
  content: 'First text',
  type: 'info',
  status: 'active',
  targetAudience: 'all',
  targetCohortId: null,
  targetUserId: null,
  linkUrl: null,
  linkText: null,
  scheduledAt: null,
  publishedAt: null,
  expiresAt: null,
  dismissible: true,
  priority: 1,
  createdBy: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})

const show = (...announcements: SystemAnnouncementItem[]) =>
  render(
    <AdminToastProvider>
      <AdminAnnouncementsView announcements={announcements} loadedAt={NOW} />
    </AdminToastProvider>
  )

const edit = (title: string) => click(buttonIn(rowOf(title), 'Edit'))

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/communications?tab=announcements')
  api.apiPost.mockReset().mockResolvedValue(ok({ message: 'Published.' }))
  api.apiPatch.mockReset().mockResolvedValue(ok({ notice: NOTICE }))
  api.apiDelete.mockReset().mockResolvedValue(ok({ message: 'Deleted.' }))
})
afterEach(cleanup)

describe('the editor', () => {
  it('shows the announcement that was opened, one after the other', async () => {
    await show(announcement({}), announcement({ id: 'a2', title: 'Second', content: 'Second text', priority: 7 }))
    await edit('First')
    expect(field('Title').value).toBe('First')
    await click(button('Cancel'))
    await edit('Second')
    expect(field('Title').value).toBe('Second')
    expect(field<HTMLTextAreaElement>('Message').value).toBe('Second text')
    expect(field('Order').value).toBe('7')
    await click(button('Cancel'))
    await click(button('New announcement'))
    expect(field('Title').value).toBe('')
  })

  it('shows and keeps the stored time', async () => {
    const scheduledAt = '2099-03-01T04:30:00.000Z'
    await show(announcement({ status: 'scheduled', scheduledAt }))
    await edit('First')
    expect(field('Planned for').value).toBe(toDateTimeLocalValue(scheduledAt))
    await type(field('Planned for'), '2099-03-02T10:15')
    await click(button('Save plan'))
    await wait()
    expect(api.apiPatch.mock.calls[0][1]).toMatchObject({
      status: 'scheduled',
      scheduledAt: new Date('2099-03-02T10:15').toISOString(),
    })
  })

  it('refuses a plan in the past', async () => {
    await show()
    await click(button('New announcement'))
    await type(field('Title'), 'Late')
    await click(radio('At a set time'))
    await type(field('Planned for'), '2020-01-01T10:00')
    await click(button('Save plan'))
    expect(pageText()).toContain('This time has passed')
    expect(api.apiPost).not.toHaveBeenCalled()
  })

  it('says before and after saving that a planned one has to be published by hand', async () => {
    await show(announcement({ status: 'scheduled', scheduledAt: '2099-03-01T04:30:00.000Z' }))
    await edit('First')
    expect(pageText()).toContain('It does not go live by itself')
    await click(button('Save plan'))
    await wait()
    expect(pageText()).toContain(NOTICE)
  })
})

describe('the list', () => {
  it('tells live, ended, planned and overdue apart', async () => {
    await show(
      announcement({ id: '1', title: 'Running' }),
      announcement({ id: '2', title: 'Over', expiresAt: '2026-12-22T06:00:00.000Z' }),
      announcement({ id: '3', title: 'Planned', status: 'scheduled', scheduledAt: '2026-12-30T06:00:00.000Z' }),
      announcement({ id: '4', title: 'Overdue', status: 'scheduled', scheduledAt: '2026-12-22T06:00:00.000Z' })
    )
    expect(rowOf('Running').textContent).toContain('Live')
    expect(rowOf('Over').textContent).toContain('Ended')
    expect(rowOf('Planned').textContent).toContain('You have to publish it then')
    expect(rowOf('Overdue').textContent).toContain('Nobody sees it yet')
    expect(pageText()).toContain('“Overdue” is waiting for you to publish it')
  })

  it('publishes only after saying who sees it', async () => {
    await show(announcement({ status: 'draft' }))
    await click(buttonIn(rowOf('First'), 'Publish'))
    expect(pageText()).toContain('Every learner sees it')
    expect(api.apiPost).not.toHaveBeenCalled()
    await click(button('Publish now'))
    await wait()
    expect(api.apiPost).toHaveBeenCalledWith('/api/admin/announcements/a1/publish', {})
  })
})
