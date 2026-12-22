/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { button, cleanup, click, deferred, render, type, wait } from './helpers/dom'
import { field, hasButton, ok, pageText } from './helpers/comms'

// Learners get this text. Nothing that was typed may get lost, and publishing is a question first.

const api = vi.hoisted(() => ({ apiPatch: vi.fn(), apiPost: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminTemplateEditor } from '@/components/admin/communications/AdminTemplateEditor'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminTemplateDetail } from '@/lib/admin/communications-service'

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

const stored = (subject: string) => ok({ message: 'Draft saved as version 2.', data: { subject_line: subject, body_html: '<p>Clean</p>' } })

beforeEach(() => {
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
