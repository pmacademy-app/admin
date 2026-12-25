/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, cleanup, click, deferred, one, press, render, type, wait } from './helpers/dom'
import { buttonIn, choose, field, hasButton, ok, pageText, radio, refused, rowOf } from './helpers/comms'

// A broadcast reaches hundreds of people: the number is confirmed, a double press sends once,
// every refusal says what to do next, and one that stopped half way can be finished.

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiDelete: vi.fn(), apiPatch: vi.fn(), apiGet: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminBroadcastsView } from '@/components/admin/communications/AdminBroadcastsView'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { BroadcastRecord, ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import { router } from './helpers/live-navigation'

const NOW = '2026-12-23T06:00:00.000Z'
const HOUR_AGO = '2026-12-23T05:00:00.000Z'
const ROUTE = '/api/admin/emails/broadcasts'

const broadcast = (over: Partial<BroadcastRecord> = {}): BroadcastRecord => ({
  id: 'b1',
  name: 'January welcome',
  description: null,
  template_key: 'auth.welcome',
  subject_override: null,
  batch_size: 50,
  status: 'draft',
  recipient_filters: {},
  scheduled_at: null,
  started_at: null,
  completed_at: null,
  sent_count: 0,
  failed_count: 0,
  skipped_count: 0,
  total_recipients: null,
  last_batch_index: 0,
  created_by: null,
  created_at: HOUR_AGO,
  updated_at: HOUR_AGO,
  ...over,
})

const template = (key: string, name: string, over: Partial<AdminTemplateListItem> = {}): AdminTemplateListItem => ({
  key,
  name,
  category: 'Transactional',
  trigger: '',
  isCritical: false,
  subjectLine: name,
  sendable: true,
  canBroadcast: true,
  requiredVariables: [],
  isPaused: false,
  liveUpdatedAt: 'template-v1',
  ...over,
})

const executed = (over: Partial<ExecuteBroadcastResult> = {}) =>
  ok({
    data: {
      broadcastId: 'b1',
      status: 'completed',
      isComplete: true,
      recipientCount: 40,
      queued: 38,
      skipped: 2,
      notQueued: 0,
      remaining: 0,
      totalQueued: 38,
      totalSkipped: 2,
      totalFailed: 0,
      notice: '38 emails are queued and go out with the next runs.',
      ...over,
    } satisfies ExecuteBroadcastResult,
  })

let people = 40
let execute: (body: unknown) => unknown

beforeEach(() => {
  people = 40
  execute = () => executed()
  window.history.replaceState(null, '', '/admin/communications?tab=broadcasts')
  router.push.mockReset()
  router.refresh.mockReset()
  api.apiDelete.mockReset()
  api.apiPatch.mockReset()
  api.apiGet.mockReset().mockResolvedValue(ok({ data: broadcast({ id: 'new-1' }) }))
  api.apiPost.mockReset().mockImplementation(async (url: string, body: unknown) => {
    if (url === `${ROUTE}/recipient-count`) return ok({ count: people })
    if (url === `${ROUTE}/recipient-sample`) return ok({ sample: [{ id: 'u1', name: 'Asha', email: 'asha@example.test' }] })
    if (url.endsWith('/execute')) return execute(body)
    if (url === ROUTE) return ok({ data: { id: 'new-1' } })
    return ok({ data: {}, message: 'Done.' })
  })
})
afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
})

const show = (broadcasts: BroadcastRecord[], over: { total?: number; totalPages?: number; page?: number } = {}) =>
  render(
    <AdminToastProvider>
      <AdminBroadcastsView
        loadedAt={NOW}
        templates={[
          template('auth.welcome', 'Welcome email'),
          template('auth.password_reset', 'Password reset', { isCritical: true, sendable: false, canBroadcast: false }),
          template('custom.launch', 'Launch', { sendable: false, canBroadcast: false }),
        ]}
        list={{ broadcasts, total: broadcasts.length, page: 1, pageSize: 25, totalPages: 1, ...over }}
      />
    </AdminToastProvider>
  )

const calls = (ending: string) => api.apiPost.mock.calls.filter(([url]) => (url as string).endsWith(ending))

describe('sending a saved broadcast', () => {
  const openConfirm = async (over: Partial<BroadcastRecord> = {}) => {
    await show([broadcast(over)])
    await click(buttonIn(rowOf('January welcome'), 'Send now'))
    await wait()
  }

  it('states the exact number, passes it on, and never calls a queued email sent', async () => {
    await openConfirm()
    await click(button('Send to 40 people now'))
    await wait()

    expect(calls('/execute')[0][1]).toEqual({
      expectedCount: 40,
      expectedUpdatedAt: HOUR_AGO,
      expectedTemplateUpdatedAt: 'template-v1',
    })
    expect(pageText()).toContain('38 emails queued')
    expect(pageText()).toContain('Left out')
    expect(pageText()).not.toMatch(/emails? (were )?sent/i)
  })

  it('wants the number typed above 50 people', async () => {
    people = 287
    await openConfirm()
    const send = button('Send to 287 people now')
    expect(send.disabled).toBe(true)
    await type(field('Type 287 to confirm'), '40')
    expect(send.disabled).toBe(true)
    await type(field('Type 287 to confirm'), '287')
    expect(send.disabled).toBe(false)
  })

  it('starts with the keyboard on Cancel, also the second time, and closes on Escape', async () => {
    people = 287
    await openConfirm()
    await click(button('Cancel'))
    await wait(20)

    const send = buttonIn(rowOf('January welcome'), 'Send now')
    send.focus()
    await click(send)
    await wait(40)
    expect(field('Type 287 to confirm')).toBeTruthy()
    expect(document.activeElement).toBe(button('Cancel'))

    await press(document.activeElement!, 'Escape')
    await wait(20)
    expect(hasButton('Send to 287 people now')).toBe(false)
  })

  it('keeps the keyboard in the dialog when a failed count is asked for again', async () => {
    const counting = deferred<unknown>()
    let answer: () => unknown = () => refused('INTERNAL', 'No.')
    const rest = api.apiPost.getMockImplementation()!
    api.apiPost.mockImplementation(async (url: string, body: unknown) =>
      url === `${ROUTE}/recipient-count` ? answer() : rest(url, body)
    )
    await openConfirm()
    await wait(40)
    const isInside = () => one('[role=alertdialog]').contains(document.activeElement)
    expect(pageText()).toContain('The number of people could not be read')
    expect(isInside()).toBe(true)

    answer = () => counting.promise
    button('Try again').focus()
    await click(button('Try again'))
    expect(pageText()).toContain('Counting…')
    expect(isInside()).toBe(true)

    counting.resolve(ok({ count: 287 }))
    await wait(40)
    expect(hasButton('Send to 287 people now')).toBe(true)
    expect(isInside()).toBe(true)
  })

  it('keeps the keyboard in the dialog when the field it was in goes away', async () => {
    people = 287
    execute = () => refused('AUDIENCE_CHANGED', 'Changed.', { currentCount: 43 })
    await openConfirm()
    await type(field('Type 287 to confirm'), '287')
    field('Type 287 to confirm').focus()
    await click(button('Send to 287 people now'))
    await wait(40)
    expect(hasButton('Send to 43 people now')).toBe(true)
    expect(one('[role=alertdialog]').contains(document.activeElement)).toBe(true)
  })

  it('sends once when the button is pressed twice', async () => {
    const answer = deferred<unknown>()
    execute = () => answer.promise
    await openConfirm()
    const send = button('Send to 40 people now')
    await click(send)
    await click(send)
    answer.resolve(executed())
    await wait()
    expect(calls('/execute')).toHaveLength(1)
  })

  it('shows the new number and asks again when the audience changed', async () => {
    execute = () => refused('AUDIENCE_CHANGED', 'Changed.', { currentCount: 43 })
    await openConfirm()
    await click(button('Send to 40 people now'))
    await wait()
    expect(pageText()).toContain('from 40 people to 43 people')

    execute = () => executed()
    await click(button('Send to 43 people now'))
    await wait()
    expect(calls('/execute')[1][1]).toMatchObject({ expectedCount: 43 })
  })

  it('needs a second yes for an old send', async () => {
    execute = () => refused('STALE_BROADCAST', 'Old.')
    await openConfirm()
    await click(button('Send to 40 people now'))
    await wait()
    expect(calls('/execute')[0][1]).not.toHaveProperty('confirmStale')

    execute = () => executed()
    await click(button('Send to 40 people now'))
    await wait()
    expect(calls('/execute')[1][1]).toMatchObject({ confirmStale: true })
  })

  it('closes and loads the list again when the text was edited meanwhile', async () => {
    execute = () => refused('CONTENT_CHANGED', 'Edited.', { templateUpdatedAt: 'template-v2' })
    await openConfirm()
    await click(button('Send to 40 people now'))
    await wait()
    expect(hasButton('Send to 40 people now')).toBe(false)
    expect(one('[role=alert]').textContent).toContain('The template was edited')
    expect(router.refresh).toHaveBeenCalled()
  })
})

describe('a broadcast that is not over', () => {
  it('offers to continue one that was cut off, with the people left', async () => {
    await show([broadcast({ status: 'sending', started_at: HOUR_AGO, total_recipients: 300, sent_count: 120 })])
    expect(rowOf('January welcome').textContent).toContain('Stopped part way')
    expect(rowOf('January welcome').textContent).toContain('Up to 180 people left')
    await click(buttonIn(rowOf('January welcome'), 'Continue sending'))
    expect(pageText()).toContain('Nobody gets this email twice')
    expect(pageText()).toContain('Already queued')
  })

  it('offers to finish a failed one', async () => {
    await show([broadcast({ status: 'failed', total_recipients: 10, sent_count: 4 })])
    buttonIn(rowOf('January welcome'), 'Finish sending')
  })

  it('leaves one alone that is being sent right now', async () => {
    await show([broadcast({ status: 'sending', updated_at: NOW, total_recipients: 300, sent_count: 120 })])
    expect(rowOf('January welcome').textContent).not.toContain('Continue sending')
  })

  it('offers to continue right away when the send from this page ended early', async () => {
    execute = () => executed({ status: 'sending', isComplete: false, queued: 20, totalQueued: 20, remaining: 18 })
    await show([broadcast()])
    await click(buttonIn(rowOf('January welcome'), 'Send now'))
    await wait()
    await click(button('Send to 40 people now'))
    await wait()
    await click(button('Done'))
    await show([broadcast({ status: 'sending', updated_at: NOW, total_recipients: 40, sent_count: 20 })])
    buttonIn(rowOf('January welcome'), 'Continue sending')
  })
})

describe('stopping a broadcast', () => {
  it('says what stops and what already went out', async () => {
    await show([broadcast({ status: 'sending', total_recipients: 300, sent_count: 120 })])
    await click(buttonIn(rowOf('January welcome'), 'Stop'))
    expect(pageText()).toContain('still waiting in the queue will not go out')
    expect(pageText()).toContain('120 emails were queued so far')
    expect(pageText()).toContain('cannot be taken back')
  })

  it('stays open and can be repeated when some emails could not be stopped', async () => {
    api.apiPost.mockResolvedValue(refused('CANCEL_INCOMPLETE', '12 emails are still waiting. Cancel again.'))
    await show([broadcast({ status: 'sending', total_recipients: 300, sent_count: 120 })])
    await click(buttonIn(rowOf('January welcome'), 'Stop'))
    await click(button('Stop broadcast'))
    await wait()
    expect(pageText()).toContain('12 emails are still waiting')

    await show([broadcast({ status: 'cancelled', total_recipients: 300, sent_count: 120 })])
    buttonIn(rowOf('January welcome'), 'Cancel again')
  })
})

describe('the list', () => {
  const queued = (over: Partial<BroadcastRecord>) =>
    broadcast({ status: 'completed', total_recipients: 700, sent_count: 700, completed_at: HOUR_AGO, ...over })

  it('does not call a broadcast over while its emails are still going out', async () => {
    await show([queued({})])
    const row = rowOf('January welcome').textContent
    expect(row).toContain('Probably still sending')
    expect(row).toContain('Queued 23 Dec 2026, 10:30 AM')
    expect(row).toContain('700 emails queued')
    expect(row).not.toContain('Completed')
    expect(row).not.toContain('Finished')
  })

  it('calls it completed when the last one must have gone out', async () => {
    await show([queued({ completed_at: '2026-12-18T05:00:00.000Z' })])
    const row = rowOf('January welcome').textContent
    expect(row).toContain('Completed')
    expect(row).not.toContain('still sending')
    // Nobody knows when the last one went out. This is when they were queued.
    expect(row).toContain('Queued 18 Dec 2026')
  })

  it('does not claim for days that three emails are still going out', async () => {
    await show([queued({ total_recipients: 3, sent_count: 3 })])
    expect(rowOf('January welcome').textContent).toContain('Completed')
  })

  describe('the numbers of a broadcast that is over', () => {
    const old = { started_at: '2026-09-10T04:00:00.000Z', completed_at: '2026-09-10T05:00:00.000Z', total_recipients: 287, sent_count: 0, failed_count: 36 }

    it.each([
      ['completed', 'No record for 251 people'],
      ['cancelled', 'No record for 251 people'],
    ] as const)('say what is missing when it is %s', async (status, missing) => {
      await show([queued({ ...old, status })])
      expect(rowOf('January welcome').textContent).toContain(missing)
    })

    it('say it for one person', async () => {
      await show([queued({ ...old, total_recipients: 37 })])
      expect(rowOf('January welcome').textContent).toContain('No record for 1 person')
    })

    it.each([
      ['they add up', queued({ total_recipients: 40, sent_count: 38, skipped_count: 1, failed_count: 1 })],
      ['the total is not known', queued({ ...old, total_recipients: null })],
      ['more were reached than counted', queued({ ...old, total_recipients: 30 })],
      ['it is still being sent', broadcast({ ...old, status: 'sending', completed_at: null })],
      ['it never started', broadcast({ total_recipients: 40 })],
      ['it was cancelled before it started', broadcast({ status: 'cancelled', total_recipients: 40 })],
    ])('stay as they are when %s', async (_, row) => {
      await show([row])
      expect(rowOf('January welcome').textContent).not.toContain('No record')
    })
  })

  it('does not wait for a broadcast that queued nothing', async () => {
    await show([queued({ sent_count: 0, skipped_count: 700 })])
    expect(rowOf('January welcome').textContent).toContain('Completed')
    expect(rowOf('January welcome').textContent).not.toContain('Stop')
  })

  it('has pages, and keeps the page in the address', async () => {
    await show([broadcast()], { total: 60, totalPages: 3 })
    await click(button('Next page'))
    expect(router.push).toHaveBeenCalledWith('/admin/communications?tab=broadcasts&page=2', { scroll: false })
  })

  it('says that it could not be read instead of showing an empty list', async () => {
    await render(
      <AdminToastProvider>
        <AdminBroadcastsView list={null} templates={null} loadedAt={NOW} />
      </AdminToastProvider>
    )
    expect(pageText()).toContain('could not be loaded')
    expect(pageText()).not.toContain('No broadcasts yet')
  })
})

describe('a new broadcast', () => {
  const next = () => click(button('Next'))
  const openLastStep = async () => {
    await show([])
    await click(button('New broadcast'))
    await type(field('Name'), 'Flow')
    await choose(field<HTMLSelectElement>('Template'), 'auth.welcome')
    await next()
    await wait()
    await next()
    await wait()
  }

  it('does not let a template be picked that cannot go out, and says why', async () => {
    await show([])
    await click(button('New broadcast'))
    const options = [...field<HTMLSelectElement>('Template').options]
    const find = (name: string) => options.find(({ text }) => text.startsWith(name))
    expect(find('Welcome email')?.disabled).toBe(false)
    expect(find('Password reset')).toMatchObject({ disabled: true, text: 'Password reset (only for signing in)' })
    expect(find('Launch')).toMatchObject({ disabled: true, text: 'Launch (cannot be sent yet)' })
  })

  it('can be scheduled for everyone, however many there are', async () => {
    people = 761
    await openLastStep()
    await click(radio('At a set time'))
    expect(pageText()).toContain('761 people right now')
    expect(pageText()).not.toContain('at most')
  })

  it('counts the people again for every new broadcast, however slow the machine is', async () => {
    // What waits for the next frame does not get it during this test.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    await openLastStep()
    expect(pageText()).toContain('40 people right now')
    await cleanup()

    people = 761
    await openLastStep()
    expect(pageText()).toContain('761 people right now')
    expect(pageText()).not.toContain('40 people right now')
  })

  it('refuses a time that has passed', async () => {
    await openLastStep()
    await click(radio('At a set time'))
    await type(field('Date and time'), '2020-01-01T10:00')
    await click(button('Schedule…'))
    expect(pageText()).toContain('This time has passed')
    expect(calls('/schedule')).toHaveLength(0)
  })

  it('schedules for the instant that was typed', async () => {
    await openLastStep()
    await click(radio('At a set time'))
    await type(field('Date and time'), '2099-01-15T09:30')
    await click(button('Schedule…'))
    await wait()
    await click(button('Schedule for 40 people'))
    await wait()
    expect(calls('/schedule')[0]).toEqual([
      `${ROUTE}/new-1/schedule`,
      {
        scheduledAt: new Date('2099-01-15T09:30').toISOString(),
        expectedCount: 40,
        expectedTemplateUpdatedAt: 'template-v1',
      },
    ])
  })

  it('says that the draft exists when sending fails, and does not create a second one', async () => {
    execute = () => refused('EMAIL_PAUSED', 'All optional email is paused.')
    await openLastStep()
    await click(button('Send…'))
    await wait()
    await click(button('Send to 40 people now'))
    await wait()
    expect(pageText()).toContain('Saved as a draft. All optional email is paused.')

    execute = () => executed()
    await click(button('Send to 40 people now'))
    await wait()
    expect(calls('/broadcasts')).toHaveLength(1)
    expect(calls('/execute')).toHaveLength(2)
  })
})

describe('a campaign', () => {
  const next = () => click(button('Next'))
  const content = { subject: 'News', heading: 'Hello', message: 'First.' }
  const write = async () => {
    await show([])
    await click(button('New broadcast'))
    await type(field('Name'), 'Weekly note')
    await click(radio('Write a campaign'))
    await type(field('Subject'), content.subject)
    await type(field('Heading'), content.heading)
    await type(field('Message'), content.message)
  }

  it('is written, then scheduled to repeat', async () => {
    await write()
    await next()
    await wait()
    await next()
    await wait()
    await click(radio('At a set time'))
    await click(radio('Every week'))
    expect(pageText()).toContain('Cancelling the one that is waiting ends the series')
    await type(field('Date and time'), '2099-01-01T10:00')
    await click(button('Schedule…'))
    await wait()
    await click(button('Schedule for 40 people'))
    await wait()

    expect(calls(ROUTE)[0][1]).toMatchObject({ template_key: 'marketing.campaign', content })
    expect(calls('/schedule')[0][1]).toMatchObject({ repeat: 'weekly' })
  })

  it('ties each problem to its field and stays on the step', async () => {
    await write()
    await type(field('Button label'), 'Read')
    await type(field('Button link'), 'http://example.org')
    await next()

    const link = field('Button link')
    expect(link.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(link.getAttribute('aria-describedby')!.split(' ')[0])?.textContent).toContain('https://')
    expect(calls(ROUTE)).toHaveLength(0)
  })

  it('is not offered in the template list', async () => {
    await render(
      <AdminToastProvider>
        <AdminBroadcastsView
          loadedAt={NOW}
          templates={[template('marketing.campaign', 'Campaigns', { canBroadcast: false })]}
          list={{ broadcasts: [], total: 0, page: 1, pageSize: 25, totalPages: 1 }}
        />
      </AdminToastProvider>
    )
    await click(button('New broadcast'))
    expect([...field<HTMLSelectElement>('Template').options].map(({ text }) => text)).toEqual(['Pick a template'])
  })

  it('offers no send by hand for the waiting one of a series', async () => {
    await show([broadcast({ status: 'scheduled', scheduled_at: '2099-01-01T09:00:00.000Z', repeat: 'weekly', content })])
    expect(pageText()).toContain('Repeats every week')
    expect(pageText()).toContain('Counted when it is sent')
    expect(rowOf('January welcome').textContent).not.toContain('Send now')
  })

  it('can be used again, without the list of people', async () => {
    await show([
      broadcast({
        status: 'completed',
        template_key: 'marketing.campaign',
        content,
        recipient_filters: { userIds: ['u1'], verification: 'verified' },
      }),
    ])
    await click(buttonIn(rowOf('January welcome'), 'Use again'))
    expect(field('Name').value).toBe('January welcome')
    expect(field('Subject').value).toBe('News')
    await next()
    await wait()
    expect(radio('People you pick').checked).toBe(true)
    await next()
    expect(pageText()).toContain('Pick at least one person')
    expect(calls(ROUTE)).toHaveLength(0)
  })
})
