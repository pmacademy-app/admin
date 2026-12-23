/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { button, cleanup, click, deferred, render, type, wait } from './helpers/dom'
import { buttonIn, choose, field, hasButton, lost, ok, pageText, radio, refused, rowOf, write } from './helpers/comms'

// The server sends to hundreds of people before it answers. When that answer gets lost, the page
// has to look up what happened. "Nobody got it" would make the admin mail everyone twice.

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiDelete: vi.fn(), apiPatch: vi.fn(), apiGet: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('next/navigation', () => import('./helpers/live-navigation'))

import { AdminBroadcastsView } from '@/components/admin/communications/AdminBroadcastsView'
import { AdminInAppNotificationView } from '@/components/admin/communications/AdminInAppNotificationView'
import { AdminToastProvider } from '@/components/admin/shell/admin-toast'
import type { BroadcastRecord } from '@/lib/admin/broadcast-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import type { InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'
import { router } from './helpers/live-navigation'

const NOW = '2026-12-23T06:00:00.000Z'
const HOUR_AGO = '2026-12-23T05:00:00.000Z'
const LATER = '2099-01-15T09:30'
const EMAILS = '/api/admin/emails/broadcasts'
const NOTES = '/api/admin/notifications/in-app'

const NEVER_TRUE = /nobody got the|create a new one|write a new one|send a new one/i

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

const note = (over: Partial<InAppBroadcastItem> = {}): InAppBroadcastItem => ({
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
  createdAt: HOUR_AGO,
  updatedAt: HOUR_AGO,
  ...over,
})

const QUEUED = { status: 'completed', total_recipients: 134, sent_count: 130, skipped_count: 4, updated_at: NOW } as const
const DELIVERED = { status: 'completed', totalTargeted: 134, totalDelivered: 130, sentAt: NOW, updatedAt: NOW } as const

/** What the server has stored. A send changes it, whether the answer arrives or not. */
let stored: { email: BroadcastRecord; note: InAppBroadcastItem }
let audience: number
/** What a request on a saved message does and answers. */
let onExecute: (body: Record<string, unknown>) => unknown
let onSchedule: (body: Record<string, unknown>) => unknown
let onRead: () => unknown

const readStored = (url: string) => (url.startsWith(EMAILS) ? ok({ data: stored.email }) : ok({ item: stored.note }))

beforeEach(() => {
  stored = { email: broadcast({ id: 'new-1' }), note: note({ id: 'new-1' }) }
  audience = 134
  onExecute = () => lost
  onSchedule = () => lost
  onRead = () => undefined
  window.history.replaceState(null, '', '/admin/communications?tab=broadcasts')
  router.refresh.mockReset()
  api.apiDelete.mockReset()
  api.apiGet.mockReset().mockImplementation(async (url: string) => {
    if (!url.startsWith(EMAILS) && !url.startsWith(NOTES)) return ok({})
    return onRead() ?? readStored(url)
  })
  api.apiPatch.mockReset().mockImplementation(async (url: string, body: Record<string, unknown>) => {
    if ('scheduledAt' in body) return onSchedule(body)
    Object.assign(url.startsWith(EMAILS) ? stored.email : stored.note, body)
    return readStored(url)
  })
  api.apiPost.mockReset().mockImplementation(async (url: string, body: Record<string, unknown>) => {
    if (url.endsWith('/recipient-count')) return ok({ count: audience })
    if (url.endsWith('/recipient-sample')) return ok({ sample: [] })
    if (url.endsWith('/execute')) return onExecute(body)
    if (url.endsWith('/schedule')) return onSchedule(body)
    if (url.endsWith('/preview')) return ok({ data: { subject: 'Welcome', html: '<p>Hello</p>' } })
    if (url === NOTES) Object.assign(stored.note, body)
    return readStored(url)
  })
})
afterEach(cleanup)

const calls = (ending: string) => api.apiPost.mock.calls.filter(([url]) => (url as string).endsWith(ending))

const showBroadcasts = (broadcasts: BroadcastRecord[] = []) =>
  render(
    <AdminToastProvider>
      <AdminBroadcastsView
        loadedAt={NOW}
        templates={[
          {
            key: 'auth.welcome',
            name: 'Welcome email',
            category: 'Transactional',
            trigger: '',
            isCritical: false,
            subjectLine: 'Welcome',
            sendable: true,
            canBroadcast: true,
            requiredVariables: [],
            isPaused: false,
            liveUpdatedAt: 'template-v1',
          } as AdminTemplateListItem,
        ]}
        list={{ broadcasts, total: broadcasts.length, page: 1, pageSize: 25, totalPages: 1 }}
      />
    </AdminToastProvider>
  )

const showNotes = (broadcasts: InAppBroadcastItem[] = []) =>
  render(
    <AdminToastProvider>
      <AdminInAppNotificationView
        status=""
        search=""
        loadedAt={NOW}
        list={{
          broadcasts,
          total: broadcasts.length,
          page: 1,
          pageSize: 25,
          totalPages: 1,
          metrics: { totalCreated: 1, totalDelivered: 0, totalRead: 0, averageReadRate: 0, scheduledCount: 0, draftCount: 1 },
        }}
      />
    </AdminToastProvider>
  )

const next = async () => {
  await click(button('Next'))
  await wait()
}

const press = async (name: string) => {
  await click(button(name))
  await wait()
}

async function writeBroadcast() {
  await showBroadcasts()
  await click(button('New broadcast'))
  await type(field('Name'), 'Flow')
  await choose(field<HTMLSelectElement>('Template'), 'auth.welcome')
  await next()
  await next()
}

async function writeNote(body = 'Hello') {
  await showNotes()
  await click(button('New note'))
  await type(field('Title'), 'Flow note')
  await write(field<HTMLTextAreaElement>('Message'), body)
  await next()
  await next()
}

const CONFIRM_COUNT = 'Type 134 to confirm'

async function confirmSend() {
  await press('Send…')
  await type(field(CONFIRM_COUNT), '134')
  await press('Send to 134 people now')
}

async function confirmSchedule() {
  await click(radio('At a set time'))
  await type(field('Date and time'), LATER)
  await press('Schedule…')
  await type(field(CONFIRM_COUNT), '134')
  await press('Schedule for 134 people')
}

const sendAndLose = (change: Partial<BroadcastRecord>) => () => {
  Object.assign(stored.email, change)
  return lost
}
const deliverAndLose = (change: Partial<InAppBroadcastItem>) => () => {
  Object.assign(stored.note, change)
  return lost
}

describe('a new broadcast whose answer got lost', () => {
  it('shows what went out, and closes the form so that it cannot be sent again', async () => {
    onExecute = sendAndLose(QUEUED)
    await writeBroadcast()
    await confirmSend()

    expect(pageText()).toContain('130 emails queued')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    expect(hasButton('Send…')).toBe(false)
    expect(calls('/execute')).toHaveLength(1)

    await press('Done')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    expect(pageText()).not.toContain('Saved as a draft')
  })

  it('offers to continue when it only got part of the way', async () => {
    onExecute = sendAndLose({ status: 'sending', total_recipients: 134, sent_count: 50, updated_at: NOW })
    await writeBroadcast()
    await confirmSend()
    expect(pageText()).toContain('Sending has started')
    expect(pageText()).not.toMatch(NEVER_TRUE)

    await press('Continue sending')
    expect(pageText()).toContain('Nobody gets this email twice')
    expect(pageText()).toContain('Already queued')
  })

  it('never says zero for emails that were not counted yet, and can check again', async () => {
    onExecute = sendAndLose({ status: 'sending', total_recipients: 134, updated_at: NOW })
    await writeBroadcast()
    await confirmSend()
    expect(pageText()).not.toMatch(/Queued ?0/)

    Object.assign(stored.email, QUEUED)
    // A fourth button does not fit in the dialog: it was cut off at every width.
    expect(pageText()).not.toContain('Open the queue')
    await press('Check again')
    expect(pageText()).toContain('130 emails queued')
    expect(pageText()).toContain('Open the queue')
  })

  it('says that it is still a draft when nothing started, and the same button sends it', async () => {
    await writeBroadcast()
    await confirmSend()
    expect(pageText()).toContain('is still a draft')
    expect(pageText()).not.toMatch(NEVER_TRUE)

    onExecute = sendAndLose(QUEUED)
    await press('Send to 134 people now')
    expect(calls('/broadcasts')).toHaveLength(1)
    expect(pageText()).toContain('130 emails queued')
  })

  it('makes no promise about nobody after a lost answer, even when the draft was still there', async () => {
    await writeBroadcast()
    await confirmSend()
    await press('Cancel')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    await click(button('Close'))
    await wait()
    expect(pageText()).toContain('Saved as a draft.')
    expect(pageText()).not.toMatch(NEVER_TRUE)
  })

  it('says that nobody knows when the look-up fails too, and only checks until it does know', async () => {
    onExecute = sendAndLose(QUEUED)
    onRead = () => lost
    await writeBroadcast()
    await confirmSend()
    expect(pageText()).toContain('it is not known whether the email went out')
    expect(pageText()).toContain('look in the list')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    expect(pageText()).not.toContain('Saved as a draft')

    onRead = () => undefined
    await press('Check again')
    expect(calls('/execute')).toHaveLength(1)
    expect(pageText()).toContain('130 emails queued')
    expect(pageText()).not.toMatch(/it is not known/i)
  })

  it('closes the form with a warning when the admin leaves without knowing', async () => {
    onExecute = sendAndLose(QUEUED)
    onRead = () => lost
    await writeBroadcast()
    await confirmSend()
    await press('Cancel')
    expect(hasButton('Send…')).toBe(false)
    expect(pageText()).toContain('It is not known whether the email went out')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    expect(pageText()).not.toContain('Saved as a draft')
  })

  it.each([
    ['a server error', { ...lost.error, kind: 'http' as const, code: 'INTERNAL_ERROR', status: 500, message: 'Something went wrong.' }],
    ['a gateway timeout', { ...lost.error, kind: 'parse' as const, code: 'MALFORMED_RESPONSE', status: 504 }],
    ['an answer nobody can read', { ...lost.error, kind: 'parse' as const, code: 'MALFORMED_RESPONSE', status: 200 }],
  ])('looks it up after %s as well', async (_name, error) => {
    onExecute = () => {
      Object.assign(stored.email, QUEUED)
      return { ok: false, error }
    }
    await writeBroadcast()
    await confirmSend()
    expect(pageText()).toContain('130 emails queued')
  })

  it('does not say that nobody got it while it is being sent', async () => {
    const answer = deferred<unknown>()
    onExecute = () => answer.promise
    await writeBroadcast()
    await confirmSend()
    expect(calls('/execute')).toHaveLength(1)
    expect(pageText()).not.toMatch(NEVER_TRUE)
    answer.resolve(lost)
    await wait()
  })

  it('still says that nobody got it after a refusal that comes before sending', async () => {
    onExecute = () => refused('EMAIL_PAUSED', 'All optional email is paused.')
    await writeBroadcast()
    await confirmSend()
    await press('Cancel')
    expect(pageText()).toContain('Saved as a draft. Nobody got the email yet.')
    expect(api.apiGet).not.toHaveBeenCalledWith(`${EMAILS}/new-1`)
  })

  it('raises no alarm when the server is gone after a clear refusal', async () => {
    onExecute = () => refused('EMAIL_PAUSED', 'All optional email is paused.')
    await writeBroadcast()
    await confirmSend()
    onRead = () => lost
    await press('Send to 134 people now')
    expect(pageText()).toContain('Could not reach the server')
    expect(pageText()).not.toMatch(/it is not known/i)
    expect(calls('/execute')).toHaveLength(1)
  })

  it('does not change or send a draft that went out in the meantime', async () => {
    onExecute = () => refused('EMAIL_PAUSED', 'All optional email is paused.')
    await writeBroadcast()
    await confirmSend()
    Object.assign(stored.email, QUEUED)
    await press('Send to 134 people now')
    expect(calls('/execute')).toHaveLength(1)
    expect(pageText()).toContain('130 emails queued')
  })
})

describe('a schedule whose answer got lost', () => {
  it('says that the email is scheduled when it is', async () => {
    onSchedule = sendAndLose({ status: 'scheduled', scheduled_at: new Date(LATER).toISOString() })
    await writeBroadcast()
    await confirmSchedule()
    expect(pageText()).toContain('Scheduled for')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    expect(hasButton('Schedule…')).toBe(false)
  })

  it('says that the email is still a draft when it is', async () => {
    await writeBroadcast()
    await confirmSchedule()
    expect(pageText()).toContain('is still a draft')
    expect(hasButton('Schedule for 134 people')).toBe(true)
  })

  it('says that nobody knows when the look-up fails too', async () => {
    onRead = () => lost
    await writeBroadcast()
    await confirmSchedule()
    expect(pageText()).toContain('it is not known whether the email is scheduled')
  })

  it('works the same for a note', async () => {
    onSchedule = deliverAndLose({ status: 'scheduled', scheduledAt: new Date(LATER).toISOString() })
    await writeNote()
    await confirmSchedule()
    expect(pageText()).toContain('Scheduled for')
    expect(pageText()).not.toMatch(NEVER_TRUE)
  })
})

describe('a new note whose answer got lost', () => {
  it('shows how many people have it', async () => {
    onExecute = deliverAndLose(DELIVERED)
    await writeNote()
    await confirmSend()
    expect(pageText()).toContain('Delivered to 130 people')
    expect(pageText()).not.toMatch(NEVER_TRUE)
    expect(hasButton('Send…')).toBe(false)
  })

  it('says that nobody knows when the look-up fails too', async () => {
    onRead = () => lost
    await writeNote()
    await confirmSend()
    expect(pageText()).toContain('it is not known whether the note went out')
    expect(pageText()).not.toMatch(NEVER_TRUE)
  })
})

describe('sending from the list when the answer got lost', () => {
  const openEmail = async (over: Partial<BroadcastRecord> = {}, label = 'Send now') => {
    stored.email = broadcast(over)
    await showBroadcasts([broadcast(over)])
    await click(buttonIn(rowOf('January welcome'), label))
    await wait()
  }
  const openNote = async (over: Partial<InAppBroadcastItem> = {}, label = 'Send now') => {
    stored.note = note(over)
    await showNotes([note(over)])
    await click(buttonIn(rowOf('Flow note'), label))
    await wait()
  }
  const confirm = async () => {
    await type(field(CONFIRM_COUNT), '134')
    await press('Send to 134 people now')
  }

  it('shows what went out', async () => {
    onExecute = sendAndLose(QUEUED)
    await openEmail()
    await confirm()
    expect(pageText()).toContain('130 emails queued')
    expect(router.refresh).toHaveBeenCalled()
  })

  it('only looks when it is asked to check again', async () => {
    onExecute = sendAndLose(QUEUED)
    onRead = () => lost
    await openEmail()
    await confirm()
    onRead = () => undefined
    await press('Check again')
    expect(calls('/execute')).toHaveLength(1)
    expect(pageText()).toContain('130 emails queued')
    expect(pageText()).not.toMatch(/it is not known/i)
  })

  it('shows what went out when a second press is refused, and never says to make a new one', async () => {
    onExecute = () => {
      Object.assign(stored.email, QUEUED)
      return refused('INVALID_STATUS', 'This broadcast is already over. Create a new one to send again.', { status: 'completed' })
    }
    await openEmail()
    await confirm()
    expect(pageText()).toContain('130 emails queued')
    expect(pageText()).not.toMatch(NEVER_TRUE)
  })

  it('says that a scheduled one is still scheduled when nothing started', async () => {
    await openEmail({ status: 'scheduled', scheduled_at: '2099-01-15T04:00:00.000Z', total_recipients: 134 })
    await confirm()
    expect(pageText()).toContain('is still scheduled')
  })

  it('says that nobody knows when the look-up fails too', async () => {
    onRead = () => lost
    await openEmail()
    await confirm()
    expect(pageText()).toContain('it is not known whether the email went out')
    await press('Cancel')
    expect(pageText()).toContain('It is not known whether the email went out')
    expect(pageText()).not.toMatch(NEVER_TRUE)
  })

  it('does not offer to continue after it was cancelled', async () => {
    onExecute = () =>
      ok({ data: { status: 'cancelled', isComplete: false, recipientCount: 134, queued: 20, skipped: 0, notQueued: 0, remaining: 114, totalQueued: 20, notice: 'It was cancelled.' } })
    await openEmail()
    await confirm()
    expect(pageText()).toContain('It was cancelled.')
    expect(hasButton('Continue sending')).toBe(false)
    expect(hasButton('Done')).toBe(true)
  })

  it('shows who has the note', async () => {
    onExecute = deliverAndLose(DELIVERED)
    await openNote()
    await confirm()
    expect(pageText()).toContain('Delivered to 130 people')
  })

  it('continues with the text the server has now, not the one from before', async () => {
    onExecute = deliverAndLose({ status: 'sending', body: 'Corrected text', totalTargeted: 134, totalDelivered: 50, updatedAt: NOW })
    await openNote()
    await confirm()
    await press('Continue sending')
    expect(pageText()).toContain('Corrected text')
    onExecute = () => ok({ status: 'completed', isComplete: true, targeted: 134, delivered: 134, skipped: 0, failed: 0, remaining: 0, notice: 'Done.' })
    await confirm()
    expect(calls('/execute')[1][1]).toMatchObject({ expectedUpdatedAt: NOW })
  })

  // The run writes to the message it is sending, so "changed" also means "being sent".
  describe('when the server says that it changed', () => {
    const changed = () => refused('CONTENT_CHANGED', 'Changed.', { updatedAt: NOW })

    it('shows the progress of an email that is being sent', async () => {
      onExecute = changed
      await openEmail({ status: 'sending', total_recipients: 134, sent_count: 50 }, 'Continue sending')
      Object.assign(stored.email, { sent_count: 90, updated_at: NOW })
      await confirm()
      expect(pageText()).toContain('Sending has started')
      expect(pageText()).toContain('90')
      expect(pageText()).not.toContain('Nothing was sent')
    })

    it('shows the progress of a note that is being sent', async () => {
      onExecute = changed
      await openNote()
      Object.assign(stored.note, { status: 'sending', totalTargeted: 134, totalDelivered: 90, updatedAt: NOW })
      await confirm()
      expect(pageText()).toContain('Sending has started')
      expect(pageText()).not.toContain('Nothing was sent')
    })

    it('says that it was edited when it really was', async () => {
      onExecute = changed
      await openEmail()
      await confirm()
      expect(pageText()).toContain('It was edited after you opened this. Nothing was sent.')
    })

    it('does not say that nothing was sent when it cannot look', async () => {
      onExecute = changed
      onRead = () => lost
      await openEmail()
      await confirm()
      expect(pageText()).not.toContain('Nothing was sent')
      expect(pageText()).toContain('it is not known whether the email went out')
    })
  })
})

describe('a note goes out with the text that was on screen', () => {
  const answerWith = (item: InAppBroadcastItem) => {
    const usual = api.apiPost.getMockImplementation()
    api.apiPost.mockImplementation(async (url: string, body: unknown) =>
      url === NOTES ? ok({ item }) : usual?.(url, body)
    )
  }

  it('refuses an earlier note that was edited since', async () => {
    answerWith(note({ id: 'old', body: 'Bye' }))
    await writeNote('Hello')
    await confirmSend()
    expect(calls('/execute')).toHaveLength(0)
    expect(pageText()).toContain('has been edited since')
    expect(pageText()).toContain('Nothing was sent')
    expect(pageText()).not.toContain('Saved as a draft')
  })

  it('refuses an earlier note that goes to other people now', async () => {
    answerWith(note({ id: 'old', audience: 'filtered', recipientFilters: { onboardingStatus: 'complete' } as never }))
    await writeNote('Hello')
    await confirmSend()
    expect(calls('/execute')).toHaveLength(0)
  })

  it('knows its own note when the database gives the filters back in another order', async () => {
    await showNotes()
    await click(button('New note'))
    await type(field('Title'), 'Flow note')
    await write(field<HTMLTextAreaElement>('Message'), 'Hello')
    await next()
    await click(radio('Everyone who matches'))
    await choose(field<HTMLSelectElement>('Lesson progress'), 'started')
    await choose(field<HTMLSelectElement>('Email address'), 'verified')
    await next()
    const usual = api.apiPost.getMockImplementation()
    api.apiPost.mockImplementation(async (url: string, body: InAppBroadcastItem) => {
      if (url !== NOTES) return usual?.(url, body)
      const recipientFilters = Object.fromEntries(Object.entries(body.recipientFilters).reverse())
      return ok({ item: { ...stored.note, ...body, recipientFilters } })
    })
    await confirmSend()
    expect(calls('/execute')).toHaveLength(1)
  })

  it('saves its own text again after someone else edited the draft', async () => {
    onExecute = () => refused('CONTENT_CHANGED', 'Changed.', { updatedAt: NOW })
    await writeNote('Hello')
    await confirmSend()
    expect(pageText()).toContain('It was edited after you opened this')
    expect(api.apiPatch).not.toHaveBeenCalled()

    Object.assign(stored.note, { body: 'Their text', updatedAt: NOW })
    onExecute = () => ok({ status: 'completed', isComplete: true, targeted: 134, delivered: 134, skipped: 0, failed: 0, remaining: 0, notice: 'Done.' })
    await next()
    await next()
    await confirmSend()
    expect(api.apiPatch.mock.calls[0][1]).toMatchObject({ body: 'Hello' })
    expect(calls('/execute')[1][1]).toMatchObject({ expectedUpdatedAt: NOW })
  })

  it('passes on the version it saved, so a later edit by someone else stops it', async () => {
    await writeNote('Hello')
    await confirmSend()
    expect(calls('/execute')[0][1]).toEqual({ expectedCount: 134, expectedUpdatedAt: HOUR_AGO })
  })

  it('shows the text next to the title before it goes out', async () => {
    await writeNote('A text to check')
    await press('Send…')
    expect(pageText()).toContain('TextA text to check')
  })
})

describe('scheduling a note', () => {
  it('sends the number and the version that were confirmed, and asks again when more people match', async () => {
    onSchedule = () => refused('AUDIENCE_CHANGED', 'More people.', { currentCount: 140 })
    await writeNote()
    await confirmSchedule()
    expect(api.apiPatch).toHaveBeenLastCalledWith(`${NOTES}/new-1`, {
      scheduledAt: new Date(LATER).toISOString(),
      expectedCount: 134,
      expectedUpdatedAt: stored.note.updatedAt,
    })
    expect(pageText()).toContain('from 134 people to 140 people')
    expect(hasButton('Schedule for 140 people')).toBe(true)
  })
})
