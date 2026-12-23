/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { button, cleanup, click, render, type, wait } from './helpers/dom'
import { buttonIn, choose, field, ok, radio, refused, rowOf, write } from './helpers/comms'

// The button of a long form stays in view while the fields scroll. An error next to a field that is
// not on screen looks like a button that does nothing, so the first one comes into view.

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiDelete: vi.fn(), apiPatch: vi.fn(), apiGet: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminAnnouncementsView } from '@/components/admin/communications/AdminAnnouncementsView'
import { AdminBroadcastsView } from '@/components/admin/communications/AdminBroadcastsView'
import { AdminCreateTemplateModal } from '@/components/admin/communications/AdminCreateTemplateModal'
import { AdminInAppNotificationView } from '@/components/admin/communications/AdminInAppNotificationView'
import { AdminSendTestEmailModal } from '@/components/admin/communications/AdminSendTestEmailModal'
import { AdminTemplateEditor } from '@/components/admin/communications/AdminTemplateEditor'
import { SendProductionEmailModal } from '@/components/admin/communications/SendProductionEmailModal'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminTemplateDetail, AdminTemplateListItem } from '@/lib/admin/communications-service'
import type { InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'

const NOW = '2026-12-23T06:00:00.000Z'
const noop = () => {}

/** What was scrolled into view last. */
let shown: Element | null
const rememberShown = (element: Element) => {
  shown = element
}

beforeEach(() => {
  shown = null
  Element.prototype.scrollIntoView = function () {
    rememberShown(this)
  }
  window.history.replaceState(null, '', '/admin/communications')
  for (const mock of Object.values(api)) mock.mockReset().mockResolvedValue(ok({ message: 'Done.' }))
  api.apiPost.mockImplementation(async (url: string) =>
    url.endsWith('/recipient-count') ? ok({ count: 40 }) : url.endsWith('/recipient-sample') ? ok({ sample: [] }) : ok({ data: {} })
  )
})
afterEach(async () => {
  await cleanup()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

const page = (view: React.ReactNode) => render(<AdminToastProvider>{view}</AdminToastProvider>)

/** The keyboard is in this field, and the field with its label and error is on screen. */
function expectAt(label: string) {
  expect(document.activeElement).toBe(field(label))
  expect(shown?.contains(field(label))).toBe(true)
  expect(shown?.textContent).toContain(label)
}

const press = (name: string) => {
  button(name).focus()
  return click(button(name))
}

describe('an announcement', () => {
  const open = async () => {
    await page(<AdminAnnouncementsView announcements={[]} loadedAt={NOW} />)
    await click(button('New announcement'))
  }

  it('goes to the first field that is missing, and then to the next one', async () => {
    await open()
    await press('Save draft')
    expectAt('Title')

    await type(field('Title'), 'Hello')
    await press('Save draft')
    expectAt('Message')
  })

  it('goes back to the same field when it is still empty', async () => {
    await open()
    await press('Save draft')
    await press('Save draft')
    expectAt('Title')
  })

  it('brings the reason into view when the server refuses it', async () => {
    api.apiPost.mockResolvedValue(refused('INTERNAL', 'The announcement was not saved.'))
    await open()
    await type(field('Title'), 'Hello')
    await write(field<HTMLTextAreaElement>('Message'), 'Text')
    await press('Save draft')
    await wait()
    expect(shown?.textContent).toContain('The announcement was not saved.')
  })
})

describe('a new broadcast', () => {
  const template = { key: 'auth.welcome', name: 'Welcome email', sendable: true, canBroadcast: true }
  const open = async () => {
    await page(
      <AdminBroadcastsView
        loadedAt={NOW}
        templates={[template as AdminTemplateListItem]}
        list={{ broadcasts: [], total: 0, page: 1, pageSize: 25, totalPages: 1 }}
      />
    )
    await click(button('New broadcast'))
  }

  it('goes to what is missing in every step', async () => {
    await open()
    await press('Next')
    expectAt('Name')

    await type(field('Name'), 'Flow')
    await press('Next')
    expectAt('Template')

    await choose(field<HTMLSelectElement>('Template'), 'auth.welcome')
    await press('Next')
    await click(radio('People you pick'))
    await press('Next')
    expectAt('People')

    await click(radio('Everyone who matches'))
    await press('Next')
    await wait()
    await click(radio('At a set time'))
    await press('Schedule…')
    expectAt('Date and time')
  })
})

describe('other forms', () => {
  it('a note that was sent or planned', async () => {
    const note = {
      id: 'n1',
      title: 'Flow note',
      body: 'Hello',
      category: 'announcement',
      priority: 'medium',
      actionUrl: null,
      audience: 'all',
      status: 'scheduled',
      scheduledAt: '2099-01-01T04:30:00.000Z',
      totalDelivered: 0,
      createdAt: NOW,
      updatedAt: NOW,
    } as InAppBroadcastItem
    await page(
      <AdminInAppNotificationView
        status=""
        search=""
        loadedAt={NOW}
        list={{
          broadcasts: [note],
          total: 1,
          page: 1,
          pageSize: 25,
          totalPages: 1,
          metrics: { totalCreated: 1, totalDelivered: 0, totalRead: 0, averageReadRate: 0, scheduledCount: 1, draftCount: 0 },
        }}
      />
    )
    await click(buttonIn(rowOf('Flow note'), 'Edit'))
    await type(field('Goes out on'), '2020-01-01T10:00')
    await press('Save changes')
    expectAt('Goes out on')
  })

  it('a new template', async () => {
    await page(<AdminCreateTemplateModal open onClose={noop} onCreated={noop} />)
    await type(field('Key'), 'cohort.launch')
    await press('Save template')
    expectAt('Subject')
  })

  it('the text of a template', async () => {
    const detail = { key: 'a.b', name: 'Recap', subjectLine: 'Your week', bodyHtml: '<p>Hello</p>', sendable: true }
    await page(<AdminTemplateEditor detail={detail as AdminTemplateDetail} />)
    await write(field<HTMLTextAreaElement>('HTML'), '')
    await press('Publish')
    expectAt('HTML')
  })

  it('one email to one learner', async () => {
    await page(<SendProductionEmailModal isOpen onClose={noop} />)
    await press('Send')
    expectAt('To')
  })

  it('a test email', async () => {
    await page(<AdminSendTestEmailModal target={{ templateKey: 'a.b', name: 'Recap' }} onClose={noop} />)
    await press('Send test')
    expectAt('Send to')
  })
})
