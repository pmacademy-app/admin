/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { button, cleanup, click, isOff, render, type, wait } from './helpers/dom'
import { field, hasButton, ok, pageText, refused, write } from './helpers/comms'

// The owner changes the words of a weekly email without seeing any HTML.

const api = vi.hoisted(() => ({ apiPatch: vi.fn(), apiPost: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { WeeklyTextEditor } from '@/components/admin/communications/WeeklyTextEditor'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { AdminTemplateDetail } from '@/lib/admin/communications-service'
import { WEEKLY_EMAIL_TEXT, type WeeklyText } from '@/lib/growth/weekly-email-text'

const KEY = 'lifecycle.weekly_next_lesson'
const { subject, preview, heading, body, button: label } = WEEKLY_EMAIL_TEXT[KEY]
const saved: WeeklyText = { subject, preview, heading, body, button: label }
const detail = { key: KEY, name: 'Next lesson', trigger: 'Quiet learners.', sendable: true, isPaused: false } as AdminTemplateDetail

const page = (text: WeeklyText) => (
  <AdminToastProvider>
    <WeeklyTextEditor templateKey={KEY} detail={detail} saved={text} />
  </AdminToastProvider>
)
const text = () => field<HTMLTextAreaElement>('Text')
const save = async () => {
  await click(button('Save'))
  await wait()
}

beforeEach(() => {
  api.apiPatch.mockReset().mockResolvedValue(ok({ message: 'Saved.' }))
  api.apiPost.mockReset().mockResolvedValue(ok({ data: { subject: 'S', html: '<p>Example</p>' } }))
})
afterEach(cleanup)

describe('WeeklyTextEditor', () => {
  it('saves the new words over the ones it was opened with', async () => {
    await render(page(saved))
    expect(isOff(button('Save'))).toBe(true)
    await write(text(), 'short and new.')
    await save()
    expect(api.apiPatch.mock.calls).toEqual([
      [`/api/admin/emails/weekly-text/${KEY}`, { text: { ...saved, body: 'short and new.' }, expected: saved }],
    ])
    expect(isOff(button('Save'))).toBe(true)
  })

  it('puts a value where the cursor was', async () => {
    await render(page({ ...saved, heading: 'Read today' }))
    await act(async () => field('Heading').focus())
    field('Heading').setSelectionRange(5, 5)
    await click(button('The lesson the button opens'))
    expect(field('Heading').value).toBe('Read {{lessonTitle}}today')
  })

  it('says what is wrong instead of saving', async () => {
    await render(page(saved))
    await type(field('Subject'), 'Hi {{postTitle}}')
    await write(text(), ' ')
    await save()
    expect(api.apiPatch).not.toHaveBeenCalled()
    expect(pageText()).toContain('This email cannot fill in {{postTitle}}')
    expect(pageText()).toContain('Write something here.')
  })

  it('goes back to the original text', async () => {
    await render(page({ ...saved, button: 'Go' }))
    await click(button('Use the original text'))
    await save()
    expect(api.apiPatch.mock.lastCall?.[1]).toMatchObject({ text: saved, expected: { button: 'Go' } })
  })

  it('keeps what was typed when someone else changed the email, and offers theirs', async () => {
    api.apiPatch.mockResolvedValue(refused('CONTENT_CHANGED', 'Someone else changed this email.'))
    await render(page(saved))
    await write(text(), 'mine.')
    await save()
    const theirs = { ...saved, body: 'theirs.' }
    await render(page(theirs))
    expect(text().value).toBe('mine.')
    expect(hasButton('Load the newer text')).toBe(true)
    await click(button('Keep my text'))
    api.apiPatch.mockResolvedValue(ok({ message: 'Saved.' }))
    await save()
    expect(api.apiPatch.mock.lastCall?.[1]).toEqual({ text: { ...saved, body: 'mine.' }, expected: theirs })
  })
})
