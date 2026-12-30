/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { all, button, cleanup, click, deferred, one, render, wait } from './helpers/dom'
import { followLink, installNavigation, traverse } from './helpers/browser-back'
import { choose, field, hasButton, ok, pageText, refused, write } from './helpers/comms'

// Unread messages come first, a status change shows at once, and one that was not saved is
// taken back instead of looking done. Another admin can work in the same inbox.

const api = vi.hoisted(() => ({ apiPatch: vi.fn(), apiPost: vi.fn() }))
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
const rowFor = (id: string) => rows().find((row) => row.textContent?.includes(`Subject ${id}`))!
const open = (id: string) => click(rowFor(id).querySelector('button')!)
const notes = () => field<HTMLTextAreaElement>('Notes')
const heading = () => one('article h2').textContent
const saveNotes = async () => {
  await click(button('Save notes'))
  await wait()
}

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
    await show([message('a', { status: 'in_progress', notes: 'Called' })])
    await open('a')
    await write(notes(), 'Called back ')
    await saveNotes()
    expect(api.apiPatch.mock.calls).toEqual([
      ['/api/admin/contact', { messageId: 'a', adminNotes: 'Called back', expectedNotes: 'Called' }],
    ])
    expect(button('Save notes').disabled).toBe(true)
  })

  // The button is off from the moment it is pressed, and a browser takes the focus from it.
  it('goes to the notes when they are saved', async () => {
    await show([message('a')])
    await open('a')
    await write(notes(), 'Called')
    button('Save notes').focus()
    await saveNotes()
    expect(document.activeElement).toBe(notes())
  })

  it('goes to the heading when the status changes, because its button goes away', async () => {
    await show([message('a')])
    await open('a')
    button('Mark as replied').focus()
    await click(button('Mark as replied'))
    expect(document.activeElement?.tagName).toBe('H2')
  })

  it('sends the status it replaces, and nothing about the notes', async () => {
    await show([message('a', { notes: 'Called' })])
    await open('a')
    await write(notes(), 'Not saved yet')
    await click(button('Mark as replied'))
    await wait()
    expect(api.apiPatch.mock.calls).toEqual([
      ['/api/admin/contact', { messageId: 'a', status: 'replied', expectedStatus: 'new' }],
    ])
    expect(notes().value).toBe('Not saved yet')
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

  describe('after a status change', () => {
    const three = () => [
      message('a'),
      message('b', { status: 'in_progress', createdAt: '2026-12-09T06:00:00.000Z' }),
      message('c', { createdAt: '2026-12-08T06:00:00.000Z' }),
    ]

    it('shows the next new message, then one in progress, and moves the focus there', async () => {
      await show(three())
      await open('a')
      await click(button('Mark as replied'))
      await wait()
      expect(heading()).toBe('Subject c')
      expect(document.activeElement?.textContent).toBe('Subject c')
      await click(button('Archive'))
      await wait()
      expect(heading()).toBe('Subject b')
    })

    it('moves on for in progress, and stays for back to new', async () => {
      await show(three())
      await open('a')
      await click(button('Mark in progress'))
      await wait()
      expect(heading()).toBe('Subject c')
      await open('a')
      await click(button('Mark as new'))
      await wait()
      expect(heading()).toBe('Subject a')
    })

    it('stays when the notes are not saved, and when saving failed', async () => {
      await show(three())
      await open('a')
      await write(notes(), 'Typed')
      await click(button('Mark as replied'))
      await wait()
      expect(heading()).toBe('Subject a')
      expect(notes().value).toBe('Typed')

      await write(notes(), '')
      api.apiPatch.mockResolvedValue(refused('NOT_SAVED', 'Try again.'))
      await click(button('Archive'))
      await wait()
      expect(heading()).toBe('Subject a')
    })
  })

  describe('many at once', () => {
    it('changes the ticked ones, keeps the ones left alone ticked, and keeps unsaved notes', async () => {
      api.apiPost.mockResolvedValue(ok({ changed: ['a'], left: ['b'], failed: [], message: '1 changed.' }))
      await show([message('a'), message('b')])
      await open('a')
      await write(notes(), 'Typed')
      await click(button('Select all 2 on this page'))
      await choose(one<HTMLSelectElement>('select[aria-label="Status for the selected"]'), 'archived')
      await click(button('Apply to 2 selected'))
      await wait()
      expect(api.apiPost).toHaveBeenCalledWith('/api/admin/contact/bulk', {
        status: 'archived',
        items: [
          { id: 'a', expectedStatus: 'new' },
          { id: 'b', expectedStatus: 'new' },
        ],
      })
      expect(rowFor('a').textContent).toContain('Archived')
      expect(rowFor('b').querySelector('input')!.checked).toBe(true)
      expect(rowFor('a').querySelector('input')!.checked).toBe(false)
      expect(notes().value).toBe('Typed')
      expect(router.refresh).toHaveBeenCalled()
    })

    it('forgets the ticks when the filter changes', async () => {
      await show([message('a'), message('b', { status: 'replied' })])
      await click(rowFor('a').querySelector('input')!)
      await choose(one<HTMLSelectElement>('select[aria-label=Status]'), 'new')
      await choose(one<HTMLSelectElement>('select[aria-label=Status]'), '')
      expect(rowFor('a').querySelector('input')!.checked).toBe(false)
    })
  })

  describe('when another admin changed the same message', () => {
    const theirs = refused('CONTENT_CHANGED', 'Someone else changed the notes of this message.', {
      current: { status: 'replied', adminNotes: 'Refund sent' },
    })
    const saveOverTheirs = async () => {
      api.apiPatch.mockResolvedValueOnce(theirs)
      await show([message('a')])
      await open('a')
      await write(notes(), 'Will reply')
      await saveNotes()
    }

    it('keeps what was typed and shows what they saved', async () => {
      await saveOverTheirs()
      expect(notes().value).toBe('Will reply')
      expect(pageText()).toContain('Someone else changed these notes')
      expect(pageText()).toContain('Refund sent')
      expect(rows()[0].textContent).toContain('Replied')
      expect(pageText()).toContain('Not saved.')
    })

    it('saves over their notes only after they were shown', async () => {
      await saveOverTheirs()
      await saveNotes()
      expect(api.apiPatch).toHaveBeenLastCalledWith('/api/admin/contact', {
        messageId: 'a',
        adminNotes: 'Will reply',
        expectedNotes: 'Refund sent',
      })
      expect(pageText()).not.toContain('Someone else changed these notes')
    })

    it('can take their notes instead', async () => {
      await saveOverTheirs()
      button('Use their notes').focus()
      await click(button('Use their notes'))
      expect(notes().value).toBe('Refund sent')
      expect(document.activeElement).toBe(notes())
      expect(button('Save notes').disabled).toBe(true)
      expect(pageText()).not.toContain('Someone else changed these notes')
    })

    it('shows the status they set when it was the status that changed', async () => {
      api.apiPatch.mockResolvedValue(refused('CONTENT_CHANGED', 'Changed.', { current: { status: 'archived', adminNotes: '' } }))
      await show([message('a')])
      await open('a')
      await click(button('Mark in progress'))
      await wait()
      expect(rows()[0].textContent).toContain('Archived')
      expect(pageText()).not.toContain('Someone else changed these notes')
    })

    it('follows a list that was read again, also after a change of its own', async () => {
      await show([message('a')])
      await open('a')
      await click(button('Mark as replied'))
      await wait()
      // The list that is still on its way does not take the change back.
      await show([message('a')])
      expect(rows()[0].textContent).toContain('Replied')
      await show([message('a', { status: 'replied' })])
      await show([message('a', { status: 'new', notes: 'Asked again' })])
      expect(rows()[0].textContent).toContain('New')
      expect(notes().value).toBe('Asked again')
    })

    it('says so before the save when the list was read again while typing', async () => {
      await show([message('a')])
      await open('a')
      await write(notes(), 'Mine')
      await show([message('a', { notes: 'Theirs' })])
      expect(notes().value).toBe('Mine')
      expect(pageText()).toContain('Someone else changed these notes')
    })
  })

  it('does not blame someone else for its own save', async () => {
    const answer = deferred<unknown>()
    api.apiPatch.mockReturnValue(answer.promise)
    await show([message('a')])
    await open('a')
    await write(notes(), 'First')
    await click(button('Save notes'))
    await write(notes(), 'First and second')
    await act(async () => answer.resolve(ok({ success: true })))
    await wait()
    expect(notes().value).toBe('First and second')
    expect(pageText()).not.toContain('Someone else')
    expect(button('Save notes').disabled).toBe(false)
  })

  describe('with notes that are not saved', () => {
    const QUESTION = 'Leave without saving?'
    let removeNavigation: () => void
    beforeEach(async () => {
      removeNavigation = installNavigation()
      window.history.replaceState(null, '', '/admin/communications?tab=contact')
      router.push.mockReset()
      await show([message('a', { notes: 'Old' }), message('b')])
      await open('a')
    })
    afterEach(() => removeNavigation())

    it('asks before another message is opened, and keeps the text', async () => {
      await write(notes(), 'New')
      await open('b')
      expect(pageText()).toContain(QUESTION)
      await click(button('Keep writing'))
      expect(heading()).toBe('Subject a')
      expect(notes().value).toBe('New')

      await open('b')
      await click(button('Leave'))
      expect(heading()).toBe('Subject b')
      expect(notes().value).toBe('')
      await open('a')
      expect(pageText()).not.toContain(QUESTION)
      expect(notes().value).toBe('Old')
    })

    it('asks before it goes back to the list on a phone', async () => {
      await write(notes(), 'New')
      await click(button('All messages'))
      expect(pageText()).toContain(QUESTION)
      await click(button('Leave'))
      expect(hasButton('Save notes')).toBe(false)
    })

    it.each([
      ['a link', followLink],
      ['browser Back', traverse],
    ])('asks before %s opens another tab', async (_, go) => {
      await write(notes(), 'New')
      expect(await go('/admin/communications?tab=queue')).toBe(true)
      expect(pageText()).toContain(QUESTION)
      await click(button('Leave'))
      expect(router.push).toHaveBeenCalledWith('/admin/communications?tab=queue')
    })

    it.each([
      ['nothing was typed', async () => {}],
      ['the text is what it was', async () => {
        await write(notes(), 'New')
        await write(notes(), 'Old')
      }],
      ['it was saved', async () => {
        await write(notes(), 'New')
        await saveNotes()
      }],
    ])('does not ask when %s', async (_, prepare) => {
      await prepare()
      expect(await followLink('/admin/users')).toBe(false)
      await open('b')
      expect(pageText()).not.toContain(QUESTION)
      expect(heading()).toBe('Subject b')
    })

    it('does not ask when the open message is pressed again', async () => {
      await write(notes(), 'New')
      await open('a')
      expect(pageText()).not.toContain(QUESTION)
      expect(notes().value).toBe('New')
    })
  })

  it('does not call an inbox empty that could not be read', async () => {
    await show(null)
    expect(pageText()).toContain('could not be loaded')
    expect(pageText()).not.toContain('No messages yet')
  })
})
