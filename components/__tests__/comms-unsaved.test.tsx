/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installNavigation, traverse } from './helpers/browser-back'
import { button, cleanup, click, one, press, render, type, wait } from './helpers/dom'
import { buttonIn, choose, field, hasButton, ok, pageText, rowOf, write } from './helpers/comms'

// Escape is easy to press by accident. Text someone wrote is only thrown away after a yes.

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiDelete: vi.fn(), apiPatch: vi.fn(), apiGet: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminAnnouncementsView } from '@/components/admin/communications/AdminAnnouncementsView'
import { AdminBroadcastsView } from '@/components/admin/communications/AdminBroadcastsView'
import { AdminInAppNotificationView } from '@/components/admin/communications/AdminInAppNotificationView'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import { router } from './helpers/live-navigation'

const NOW = '2026-12-23T06:00:00.000Z'

const showBroadcasts = () =>
  render(
    <AdminToastProvider>
      <AdminBroadcastsView
        loadedAt={NOW}
        templates={[{ key: 'auth.welcome', name: 'Welcome email', sendable: true, canBroadcast: true } as AdminTemplateListItem]}
        list={{ broadcasts: [], total: 0, page: 1, pageSize: 25, totalPages: 1 }}
      />
    </AdminToastProvider>
  )

const showNotes = () =>
  render(
    <AdminToastProvider>
      <AdminInAppNotificationView
        status=""
        search=""
        loadedAt={NOW}
        list={{
          broadcasts: [],
          total: 0,
          page: 1,
          pageSize: 25,
          totalPages: 1,
          metrics: { totalCreated: 0, totalDelivered: 0, totalRead: 0, averageReadRate: 0, scheduledCount: 0, draftCount: 0 },
        }}
      />
    </AdminToastProvider>
  )

const announcement: SystemAnnouncementItem = {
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
}

const showAnnouncements = () =>
  render(
    <AdminToastProvider>
      <AdminAnnouncementsView announcements={[announcement]} loadedAt={NOW} />
    </AdminToastProvider>
  )

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/communications?tab=broadcasts')
  api.apiPatch.mockReset().mockResolvedValue(ok({}))
  api.apiDelete.mockReset().mockResolvedValue(ok({}))
  api.apiGet.mockReset().mockResolvedValue(ok({ data: { id: 'new-1', status: 'draft' } }))
  api.apiPost.mockReset().mockImplementation(async (url: string) => {
    if (url.endsWith('/recipient-count')) return ok({ count: 40 })
    if (url.endsWith('/recipient-sample')) return ok({ sample: [] })
    return ok({ data: { id: 'new-1', status: 'draft', updated_at: NOW } })
  })
})
afterEach(cleanup)

const QUESTION = 'Close without saving?'
const escape = async () => {
  await press(one('[role=dialog] input'), 'Escape')
  await wait()
}
/** True when the browser would ask before the tab closes. */
const asksBeforeTabCloses = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

const DIALOGS = [
  {
    name: 'the broadcast wizard',
    open: async () => {
      await showBroadcasts()
      await click(button('New broadcast'))
    },
    write: () => type(field('Name'), 'January news'),
    text: () => field('Name').value,
    written: 'January news',
  },
  {
    name: 'the note wizard',
    open: async () => {
      await showNotes()
      await click(button('New note'))
    },
    write: () => write(field<HTMLTextAreaElement>('Message'), 'A long text'),
    text: () => field<HTMLTextAreaElement>('Message').value,
    written: 'A long text',
  },
  {
    name: 'a new announcement',
    open: async () => {
      await showAnnouncements()
      await click(button('New announcement'))
    },
    write: () => write(field<HTMLTextAreaElement>('Message'), 'A long text'),
    text: () => field<HTMLTextAreaElement>('Message').value,
    written: 'A long text',
  },
  {
    name: 'an announcement that is changed',
    open: async () => {
      await showAnnouncements()
      await click(buttonIn(rowOf('First'), 'Edit'))
    },
    write: () => type(field('Title'), 'Second'),
    text: () => field('Title').value,
    written: 'Second',
  },
]

describe.each(DIALOGS)('$name', ({ open, write: writeText, text, written }) => {
  it('closes at once when nothing was typed', async () => {
    await open()
    expect(asksBeforeTabCloses()).toBe(false)
    await escape()
    expect(pageText()).not.toContain(QUESTION)
    expect(hasButton('Cancel')).toBe(false)
  })

  it('asks first when something was typed, and keeps it', async () => {
    await open()
    await writeText()
    await escape()
    expect(pageText()).toContain(QUESTION)
    await click(button('Keep writing'))
    await wait()
    expect(text()).toBe(written)
  })

  it('asks for the buttons and the browser tab too', async () => {
    await open()
    await writeText()
    expect(asksBeforeTabCloses()).toBe(true)
    await click(button('Close'))
    expect(pageText()).toContain(QUESTION)
    await click(button('Keep writing'))
    await wait()
    await click(button('Cancel'))
    expect(pageText()).toContain(QUESTION)
  })

  it('asks when browser Back would take the dialog away', async () => {
    const removeNavigation = installNavigation()
    try {
      router.push.mockReset()
      await open()
      await writeText()
      // Another page of the same list keeps the dialog.
      expect(await traverse('/admin/communications?tab=broadcasts&page=2')).toBe(false)
      expect(await traverse('/admin/communications?tab=overview')).toBe(true)
      expect(pageText()).toContain(QUESTION)
      expect(text()).toBe(written)
      await click(button('Close without saving'))
      await wait()
      expect(router.push).toHaveBeenCalledWith('/admin/communications?tab=overview')
      expect(hasButton('Cancel')).toBe(false)
    } finally {
      removeNavigation()
    }
  })

  it('closes after a yes, and lets go of the browser tab', async () => {
    await open()
    await writeText()
    await escape()
    await click(button('Close without saving'))
    await wait()
    expect(pageText()).not.toContain(QUESTION)
    expect(hasButton('Cancel')).toBe(false)
    expect(asksBeforeTabCloses()).toBe(false)
  })
})

describe('a broadcast that is saved as a draft', () => {
  const saveByTryingToSend = async () => {
    await showBroadcasts()
    await click(button('New broadcast'))
    await type(field('Name'), 'January news')
    await choose(field<HTMLSelectElement>('Template'), 'auth.welcome')
    await click(button('Next'))
    await wait()
    await click(button('Next'))
    await wait()
    await click(button('Send…'))
    await wait()
    api.apiPost.mockImplementation(async (url: string) =>
      url.endsWith('/execute')
        ? { ok: false, error: { kind: 'http', status: 409, code: 'EMAIL_PAUSED', message: 'Paused.' } }
        : ok({ data: { id: 'new-1', status: 'draft', updated_at: NOW } })
    )
    await click(button('Send to 40 people now'))
    await wait()
    await click(button('Cancel'))
    await wait()
  }

  it('closes without a question, because nothing is lost', async () => {
    await saveByTryingToSend()
    await click(button('Close'))
    await wait()
    expect(pageText()).not.toContain(QUESTION)
    expect(pageText()).toContain('Saved as a draft. Nobody got the email yet.')
  })

  it('asks about what was changed since, and says that the draft stays', async () => {
    await saveByTryingToSend()
    await click(button('Back'))
    await click(button('Back'))
    await type(field('Name'), 'February news')
    await escape()
    expect(pageText()).toContain(QUESTION)
    expect(pageText()).toContain('The draft stays the way it was last saved')
  })
})
