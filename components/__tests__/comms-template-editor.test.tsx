/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { followLink } from './helpers/browser-back'
import { all, button, cleanup, click, deferred, isOff, one, render, type, wait } from './helpers/dom'
import { field, hasButton, ok, pageText, refused } from './helpers/comms'

// Learners get this text. Nothing that was typed may get lost, and publishing is a question first.

const api = vi.hoisted(() => ({ apiPatch: vi.fn(), apiPost: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminTemplateEditor } from '@/components/admin/communications/AdminTemplateEditor'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminTemplateDetail } from '@/lib/admin/communications-service'
import { router } from './helpers/live-navigation'

const detail = (over: Partial<AdminTemplateDetail> = {}) =>
  ({
    key: 'learning.weekly_recap',
    name: 'Weekly recap',
    category: 'Scheduled',
    trigger: 'Learners who studied that week.',
    isCritical: false,
    isPaused: false,
    sendable: true,
    subjectLine: 'Your week',
    bodyHtml: '<p>Hello</p>',
    hasCustomVersion: true,
    versionStatus: 'published',
    currentVersion: 1,
    ...over,
  }) as AdminTemplateDetail

const show = (template: AdminTemplateDetail) =>
  render(
    <AdminToastProvider>
      <AdminTemplateEditor detail={template} />
    </AdminToastProvider>
  )

const stored = (subject: string, version = 2) =>
  ok({ message: `Draft saved as version ${version}.`, data: { subject_line: subject, body_html: '<p>Clean</p>', version } })
const html = () => field<HTMLTextAreaElement>('HTML')
const saveDraft = async (subject: string) => {
  await type(field('Subject'), subject)
  await click(button('Save draft'))
  await wait()
}
const lastBody = () => api.apiPatch.mock.lastCall?.[1]

beforeEach(() => {
  router.refresh.mockReset()
  router.push.mockReset()
  api.apiPatch.mockReset()
  api.apiPost.mockReset()
})
afterEach(cleanup)

describe('AdminTemplateEditor', () => {
  it('keeps what was typed while the draft was being saved', async () => {
    const answer = deferred<unknown>()
    api.apiPatch.mockReturnValue(answer.promise)
    await show(detail())
    await type(field('Subject'), 'First')
    await click(button('Save draft'))
    await type(field('Subject'), 'Second')
    await act(async () => answer.resolve(stored('First')))
    await wait()
    expect(field('Subject').value).toBe('Second')
    // The HTML was not touched since, so it shows what the server stored.
    expect(field<HTMLTextAreaElement>('HTML').value).toBe('<p>Clean</p>')
  })

  it('asks before it publishes', async () => {
    api.apiPatch.mockResolvedValue(stored('New'))
    await show(detail())
    await type(field('Subject'), 'New')
    await click(button('Publish'))
    expect(api.apiPatch).not.toHaveBeenCalled()
    expect(pageText()).toContain('Everyone who gets this email from now on gets this text')
  })

  it('says which version the text is based on', async () => {
    api.apiPatch.mockResolvedValue(stored('First', 5))
    await show(detail({ currentVersion: 4 }))
    await saveDraft('First')
    expect(lastBody()).toMatchObject({ status: 'draft', expectedVersion: 4 })
    // Its own save is the newest version, also before the page is read again.
    await saveDraft('Second')
    expect(lastBody()).toMatchObject({ expectedVersion: 5 })
  })

  it('says that the text is based on the built-in one', async () => {
    api.apiPatch.mockResolvedValue(stored('First', 1))
    await show(detail({ hasCustomVersion: false }))
    await saveDraft('First')
    expect(lastBody()).toMatchObject({ expectedVersion: 0 })
  })

  describe('when someone else saved a newer version', () => {
    const theirs = detail({ currentVersion: 3, subjectLine: 'Theirs', bodyHtml: '<p>Theirs</p>' })
    const NEWER = 'There is a newer version of this email'
    /** The refused save reads the page again, which brings the newer version. */
    const saveAnOldCopy = async () => {
      api.apiPatch.mockResolvedValueOnce(refused('CONTENT_CHANGED', 'Someone else saved a newer version.', { version: 3 }))
      await show(detail())
      await saveDraft('Mine')
      expect(router.refresh).toHaveBeenCalledTimes(1)
      await show(theirs)
    }

    it('keeps the text and offers both ways on', async () => {
      await saveAnOldCopy()
      expect(field('Subject').value).toBe('Mine')
      expect(html().value).toBe('<p>Hello</p>')
      expect(pageText()).toContain(NEWER)

      await click(button('Load the newer version'))
      expect(field('Subject').value).toBe('Theirs')
      expect(html().value).toBe('<p>Theirs</p>')
      expect(pageText()).not.toContain(NEWER)
      expect(isOff(button('Save draft'))).toBe(true)
    })

    it('can keep the text and save it on top', async () => {
      await saveAnOldCopy()
      await click(button('Keep my text'))
      expect(field('Subject').value).toBe('Mine')
      expect(pageText()).not.toContain(NEWER)
      api.apiPatch.mockResolvedValue(stored('Mine', 4))
      await click(button('Save draft'))
      await wait()
      expect(lastBody()).toMatchObject({ subjectLine: 'Mine', expectedVersion: 3 })
    })

    it.each(['Keep my text', 'Load the newer version'])('goes to the text after “%s”', async (choice) => {
      await saveAnOldCopy()
      button(choice).focus()
      await click(button(choice))
      expect(document.activeElement).toBe(html())
    })

    it('closes the question about publishing, so the choice is in view', async () => {
      api.apiPatch.mockResolvedValue(refused('CONTENT_CHANGED', 'Someone else saved a newer version.', { version: 3 }))
      await show(detail())
      await type(field('Subject'), 'Mine')
      await click(button('Publish'))
      await click([...one('[role=alertdialog]').querySelectorAll('button')].find((el) => el.textContent === 'Publish')!)
      await wait()
      expect(all('[role=alertdialog]')).toHaveLength(0)
      expect(pageText()).toContain('Someone else saved a newer version.')
      expect(field('Subject').value).toBe('Mine')
      expect(router.refresh).toHaveBeenCalledTimes(1)
    })

    it('follows the newer version when nothing was typed', async () => {
      await show(detail())
      await show(theirs)
      expect(field('Subject').value).toBe('Theirs')
      expect(pageText()).not.toContain(NEWER)
    })

    it('does not take an older answer for a newer version', async () => {
      api.apiPatch.mockResolvedValue(stored('Mine', 4))
      await show(detail({ currentVersion: 3 }))
      await saveDraft('Mine')
      await show(detail({ currentVersion: 3 }))
      expect(field('Subject').value).toBe('Mine')
      expect(pageText()).not.toContain(NEWER)
    })
  })

  describe('leaving the editor', () => {
    const QUESTION = 'Leave without saving?'

    it('asks when the text was changed, and keeps it', async () => {
      await show(detail())
      await type(field('Subject'), 'Mine')
      expect(await followLink('/admin/communications?tab=templates')).toBe(true)
      expect(pageText()).toContain(QUESTION)
      await click(button('Keep writing'))
      expect(field('Subject').value).toBe('Mine')
      expect(router.push).not.toHaveBeenCalled()

      await followLink('/admin/communications?tab=templates')
      await click(button('Leave'))
      expect(router.push).toHaveBeenCalledWith('/admin/communications?tab=templates')
    })

    it.each([
      ['nothing was changed', async () => {}],
      ['the text is what it was', async () => {
        await type(field('Subject'), 'Mine')
        await type(field('Subject'), 'Your week')
      }],
      ['the changes were just saved', async () => {
        api.apiPatch.mockResolvedValue(stored('Mine'))
        await saveDraft('Mine')
      }],
    ])('does not ask when %s', async (_, prepare) => {
      await show(detail())
      await prepare()
      expect(await followLink('/admin/communications?tab=templates')).toBe(false)
      expect(pageText()).not.toContain(QUESTION)
    })
  })

  it('opens an email for signing in read only', async () => {
    await show(detail({ key: 'auth.password_reset', isCritical: true, sendable: false }))
    expect(field('Subject').readOnly).toBe(true)
    expect(field<HTMLTextAreaElement>('HTML').readOnly).toBe(true)
    expect(hasButton('Publish')).toBe(false)
    expect(hasButton('Save draft')).toBe(false)
  })

  it('explains a template the learner site cannot send', async () => {
    await show(detail({ sendable: false, notSendableReason: 'The learner site cannot send this template yet.' }))
    expect(pageText()).toContain('The learner site cannot send this template yet.')
    expect(pageText()).toContain('Nobody gets this text yet')
  })
})
