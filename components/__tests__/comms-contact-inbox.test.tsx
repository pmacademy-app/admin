/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { all, button, cleanup, click, deferred, one, render, wait } from './helpers/dom'
import { choose, field, ok, pageText, refused } from './helpers/comms'

// Unread messages come first, a status change shows at once, and one that was not saved is
// taken back instead of looking done.

const api = vi.hoisted(() => ({ apiPatch: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminContactInbox } from '@/components/admin/communications/AdminContactInbox'
import type { ContactMessage } from '@/components/admin/communications/contact-message'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import { router } from './helpers/live-navigation'

const message = (id: string, over: Partial<ContactMessage> = {}): ContactMessage => ({
  id,
  userId: null,
  name: `Person ${id}`,
  email: `${id}@example.test`,
  subject: `Subject ${id}`,
  topic: 'general',
  message: `Text ${id}`,
  status: 'new',
  isEmail: false,
  notes: '',
  createdAt: '2026-12-10T06:00:00.000Z',
  ...over,
})

const show = (loaded: ContactMessage[] | null) =>
  render(
    <AdminToastProvider>
      <AdminContactInbox loaded={loaded} limit={100} />
    </AdminToastProvider>
  )

const rows = () => all('ul[aria-label=Messages] > li')
const open = (id: string) => click(rows().find((row) => row.textContent?.includes(`Subject ${id}`))!.querySelector('button')!)

beforeEach(() => {
  router.refresh.mockReset()
  api.apiPatch.mockReset().mockResolvedValue(ok({ success: true }))
})
afterEach(cleanup)

describe('AdminContactInbox', () => {
  it('lists unread messages first and filters by status', async () => {
    await show([message('a', { status: 'replied', createdAt: '2026-12-20T06:00:00.000Z' }), message('b')])
    expect(rows().map((row) => row.textContent?.includes('Subject b'))).toEqual([true, false])
    await choose(one<HTMLSelectElement>('select[aria-label=Status]'), 'replied')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].textContent).toContain('Subject a')
  })

  it('shows a new status at once, and takes it back when it was not saved', async () => {
    const answer = deferred<unknown>()
    api.apiPatch.mockReturnValue(answer.promise)
    await show([message('a')])
    await open('a')
    await click(button('Mark as replied'))
    expect(rows()[0].textContent).toContain('Replied')

    await act(async () => answer.resolve(refused('NOT_SAVED', 'Try again.')))
    await wait()
    expect(rows()[0].textContent).toContain('New')
    expect(rows()[0].textContent).not.toContain('Replied')
    expect(one('[role=alert]').textContent).toContain('Not saved. Try again.')
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('saves notes without touching the status', async () => {
    await show([message('a', { status: 'in_progress' })])
    await open('a')
    const notes = field<HTMLTextAreaElement>('Notes')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(notes, 'Called back')
      notes.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(button('Save notes'))
    await wait()
    expect(api.apiPatch).toHaveBeenCalledWith('/api/admin/contact', {
      messageId: 'a',
      status: 'in_progress',
      adminNotes: 'Called back',
    })
  })

  it('answers through the mail program of the owner, and goes back to the list on a phone', async () => {
    await show([message('a')])
    await open('a')
    expect(one<HTMLAnchorElement>('a[href^="mailto:"]').getAttribute('href')).toBe(
      'mailto:a@example.test?subject=Re%3A%20Subject%20a'
    )
    expect(rows()[0].closest('.max-lg\\:hidden')).not.toBeNull()
    await click(button('All messages'))
    expect(rows()[0].closest('.max-lg\\:hidden')).toBeNull()
  })

  it('does not call an inbox empty that could not be read', async () => {
    await show(null)
    expect(pageText()).toContain('could not be loaded')
    expect(pageText()).not.toContain('No messages yet')
  })
})
