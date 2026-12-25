import { describe, expect, it, vi } from 'vitest'
import { describeActivity, describeSkip } from '@/components/admin/communications/activity-text'
import { announcementState } from '@/components/admin/communications/announcement-state'
import { EMAIL_COPY, inPlainWords } from '@/components/admin/communications/automation-copy'
import { replyHref, sortForReading, toContactMessage } from '@/components/admin/communications/contact-message'
import { readFutureTime } from '@/components/admin/communications/DateTimeField'
import { canRetryEmail, explainFailure, explainSkip } from '@/components/admin/communications/email-status'
import { describeSendPace } from '@/components/admin/communications/send-pace'
import { describeSendProblem } from '@/components/admin/communications/send-problem'
import { broadcastStanding, emailOutcome, inAppOutcome, noteStanding } from '@/components/admin/communications/send-outcome'
import { canContinue, continueLabel, describeLeft, describeUnfinished } from '@/components/admin/communications/send-state'
import { filterTemplates } from '@/components/admin/communications/template-filter'
import { toTabId } from '@/app/admin/(console)/communications/tabs'
import type { SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import { refused } from './helpers/comms'

vi.mock('server-only', () => ({}))

const NOW = Date.parse('2026-12-23T06:00:00.000Z')
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

describe('why a send was refused', () => {
  const problem = (code: string, extra?: Record<string, unknown>) =>
    describeSendProblem(refused(code, 'Server text.', extra).error, 287)

  it('names both numbers when the audience changed, and keeps the new one to ask again', () => {
    const result = problem('AUDIENCE_CHANGED', { currentCount: 301 })
    expect(result.currentCount).toBe(301)
    expect(result.message).toContain('from 287 people to 301 people')
    expect(result.message).toContain('Nothing was sent')
  })

  it('lists the values a broadcast cannot fill in', () => {
    expect(problem('MISSING_VARIABLES', { missingVariables: ['badgeName', 'xp'] }).message).toContain('badgeName, xp')
  })

  it('asks once more for an old one, and leaves it to the server whether it ever started', () => {
    expect(problem('STALE_BROADCAST', { startedAt: '2026-12-01T00:00:00.000Z' })).toEqual({
      message: 'Server text.',
      isStale: true,
    })
  })

  it('asks to read an edited message again', () => {
    expect(problem('CONTENT_CHANGED', { templateUpdatedAt: 'x' })).toMatchObject({ isContentChanged: true })
    expect(problem('CONTENT_CHANGED', { templateUpdatedAt: 'x' }).message).toMatch(/^The template was edited/)
    expect(problem('CONTENT_CHANGED', {}).message).toMatch(/^It was edited/)
  })

  it('says when to try again after too many sends, and passes on what it does not know', () => {
    expect(problem('RATE_LIMITED', { resetInMs: 41_200 }).message).toContain('Try again in 42 seconds')
    expect(problem('SOMETHING_NEW').message).toBe('Server text.')
  })
})

describe('what is left to do after a send', () => {
  const email = (status: string) => emailOutcome({ status, isComplete: false, queued: 5, notQueued: 2, remaining: 9 } as never)
  const inApp = (status: string) => inAppOutcome({ status, isComplete: false, delivered: 5, failed: 2, remaining: 9 } as never)

  it('can go on while people are left, but not after it was cancelled', () => {
    expect(email('sending').canContinue).toBe(true)
    expect(inApp('sending').canContinue).toBe(true)
    expect(email('cancelled').canContinue).toBe(false)
    expect(inApp('cancelled').canContinue).toBe(false)
  })

  it('does not promise another try after it was cancelled', () => {
    expect(JSON.stringify(email('sending').rows)).toContain('Continuing tries them again')
    expect(JSON.stringify([email('cancelled').rows, inApp('cancelled').rows])).not.toContain('Continuing')
  })

  it('says the same for one that was looked up', () => {
    const broadcast = (status: string) => broadcastStanding({ status, total_recipients: 9, sent_count: 4, skipped_count: 0, failed_count: 0 } as never)
    const note = (status: string) => noteStanding({ status, totalTargeted: 9, totalDelivered: 4 } as never)
    for (const status of ['sending', 'failed']) {
      expect(broadcast(status).canContinue).toBe(true)
      expect(note(status).canContinue).toBe(true)
    }
    for (const status of ['cancelled', 'completed', 'scheduled']) {
      expect(broadcast(status).canContinue).toBe(false)
      expect(note(status).canContinue).toBe(false)
    }
  })
})

describe('a message that started and is not over', () => {
  const sending = (minutes: number, scheduledAt: string | null = null, isCutOff = false) => ({
    status: 'sending',
    scheduledAt,
    updatedAt: minutesAgo(minutes),
    isCutOff,
  })

  it('is left alone while something is working on it', () => {
    expect(describeUnfinished(sending(0.5), NOW)?.label).toBe('Sending')
    expect(canContinue(sending(0.5), NOW)).toBe(false)
    // The learner site comes back to a scheduled one every 5 minutes.
    expect(canContinue(sending(6, minutesAgo(30)), NOW)).toBe(false)
  })

  it('can be continued once nobody is on it', () => {
    expect(describeUnfinished(sending(2), NOW)?.label).toBe('Stopped part way')
    expect(canContinue(sending(2), NOW)).toBe(true)
    expect(canContinue(sending(11, minutesAgo(30)), NOW)).toBe(true)
  })

  it('can be continued right away when this page saw it end early', () => {
    expect(canContinue(sending(0, null, true), NOW)).toBe(true)
  })

  it('calls the button of a failed one "Finish sending"', () => {
    const failed = { status: 'failed', scheduledAt: null, updatedAt: minutesAgo(0) }
    expect(canContinue(failed, NOW)).toBe(true)
    expect(continueLabel('failed')).toBe('Finish sending')
    expect(continueLabel('sending')).toBe('Continue sending')
  })

  it('counts who is left, and has nothing to say about the other states', () => {
    expect(describeLeft(300, 120)).toBe('Up to 180 people left')
    expect(describeLeft(300, 300)).toBeNull()
    expect(describeUnfinished({ status: 'completed', scheduledAt: null, updatedAt: minutesAgo(0) }, NOW)).toBeNull()
  })
})

describe('a failed or held back email', () => {
  it.each([
    ['Lease expired: max attempts reached', /stopped half way every time/],
    ['Lease expired', /went back into the queue/],
    ['not_enough_credits', /no sends left/],
    ['HTTP 429', /Too many emails/],
    ['550 mailbox unavailable', /Retrying will not help/],
  ])('explains "%s"', (message, text) => {
    expect(explainFailure(message)).toMatch(text)
  })

  it('does not guess about an unknown failure', () => {
    expect(explainFailure('E_WEIRD')).toBeNull()
    expect(explainSkip('new_reason')).toBeNull()
  })

  it('offers no retry where a person or the owner said no', () => {
    for (const reason of ['opted_out', 'broadcast_cancelled', 'broadcast_cancelled_in_flight']) {
      expect(canRetryEmail('skipped', reason)).toBe(false)
      expect(explainSkip(reason)).toBeTruthy()
    }
    expect(canRetryEmail('skipped', 'global_pause_active')).toBe(true)
    expect(canRetryEmail('failed', null)).toBe(true)
    expect(canRetryEmail('delivered', null)).toBe(false)
  })
})

describe('how long a broadcast takes', () => {
  it('follows the pace of the learner site', () => {
    expect(describeSendPace(12)).toContain('within about 5 minutes')
    expect(describeSendPace(140)).toContain('about 1 hour')
    expect(describeSendPace(761)).toContain('about 3 days')
  })
})

describe('a planned time', () => {
  it('has to lie ahead', () => {
    expect(readFutureTime('').error).toBeTruthy()
    expect(readFutureTime('2020-01-01T10:00').error).toContain('has passed')
    expect(readFutureTime('2099-01-01T10:00')).toEqual({ iso: new Date('2099-01-01T10:00').toISOString(), error: null })
  })
})

describe('announcement states', () => {
  const item = (over: Partial<SystemAnnouncementItem>) =>
    ({ status: 'active', expiresAt: null, scheduledAt: null, ...over }) as SystemAnnouncementItem

  it('knows that a live one with an end in the past is over', () => {
    expect(announcementState(item({ expiresAt: minutesAgo(1) }), NOW)).toBe('ended')
    expect(announcementState(item({}), NOW)).toBe('live')
  })

  it('knows that a scheduled one waits for the owner after its time', () => {
    expect(announcementState(item({ status: 'scheduled', scheduledAt: minutesAgo(1) }), NOW)).toBe('due')
    expect(announcementState(item({ status: 'scheduled', scheduledAt: minutesAgo(-60) }), NOW)).toBe('scheduled')
  })
})

describe('contact messages', () => {
  const message = (id: string, status: string, createdAt: string) =>
    toContactMessage({ id, status, created_at: createdAt, email: 'a+b@example.test', subject: 'Hello & bye' })

  it('puts unread first, then the newest', () => {
    const sorted = sortForReading([
      message('replied-new', 'replied', '2026-12-20'),
      message('unread-old', 'new', '2026-12-01'),
      message('unread-new', 'new', '2026-12-10'),
    ])
    expect(sorted.map(({ id }) => id)).toEqual(['unread-new', 'unread-old', 'replied-new'])
  })

  it('counts an unknown status as new, so nobody overlooks it', () => {
    expect(message('x', 'snoozed', '2026-12-01').status).toBe('new')
  })

  it('opens a reply with the address and subject escaped', () => {
    expect(replyHref(message('x', 'new', ''))).toBe('mailto:a%2Bb@example.test?subject=Re%3A%20Hello%20%26%20bye')
  })
})

describe('plain names', () => {
  it('uses template names in the activity list, never keys', () => {
    const line = describeActivity({
      id: '1',
      type: 'email',
      title: 'achievement.badge_earned',
      detail: 'asha@example.test · dead_letter',
      timestamp: minutesAgo(1),
    } as Parameters<typeof describeActivity>[0])
    expect(line).toEqual({ title: 'Badge earned', detail: 'asha@example.test. Gave up.' })
  })

  it.each([
    ['automation_disabled:achievement.badge_earned', 'This kind of email was switched off when its turn came'],
    ['user_preference_disabled:achievement', 'They turned these off'],
    ['user_disabled_marketing_in_app', 'They turned these off'],
    ['lifecycle_holdout:lifecycle.streak_broken', 'In the comparison group'],
  ])('says "%s" in words', (reason, text) => {
    expect(describeSkip(reason)).toBe(text)
  })

  it.each([
    // Every other reason in the web repo's lib/notifications/queue/processor.ts.
    'email_system_disabled_via_flags',
    'global_pause_active',
    'suppression_check_failed',
    'email_suppressed',
    'preferences_read_failed',
    'frequency_capped',
    'frequency_check_failed',
    'expired',
    'duplicate_broadcast_user',
    'duplicate_event_id',
    'duplicate_db_constraint',
  ])('has a sentence for "%s"', (reason) => {
    expect(explainSkip(reason)).toMatch(/^[A-Z][^_]+\.$/)
  })

  it('has a name and an audience for every email that goes out by itself', async () => {
    const { AUTOMATION_METADATA } = await import('@/lib/notifications/automations/service')
    expect(Object.keys(EMAIL_COPY).sort()).toEqual(AUTOMATION_METADATA.map(({ key }) => key).sort())
  })

  it('does not say who gets a template that nothing sends', () => {
    const template = { key: 'custom.cohort_launch', name: 'x', trigger: 'Manual / Hook' }
    expect(inPlainWords(template)).toMatchObject({ name: 'Cohort launch', trigger: 'Nothing sends this by itself.' })
  })
})

describe('template filter', () => {
  const template = (key: string, over: Partial<AdminTemplateListItem>) =>
    ({ key, name: key, subjectLine: '', sendable: true, canBroadcast: true, isPaused: false, ...over }) as AdminTemplateListItem
  const templates = [
    template('ok', {}),
    template('paused', { isPaused: true }),
    template('unknown', { isPaused: null }),
    template('blocked', { sendable: false, canBroadcast: false }),
  ]
  const keys = (filter: Parameters<typeof filterTemplates>[1]) => filterTemplates(templates, filter, '').map(({ key }) => key)

  it('keeps paused and unsendable templates apart', () => {
    expect(keys('broadcast')).toEqual(['ok', 'unknown'])
    expect(keys('paused')).toEqual(['paused'])
    expect(keys('unsendable')).toEqual(['blocked'])
  })
})

describe('the open tab', () => {
  it('falls back to the overview for an unknown name', () => {
    expect(toTabId('nonsense')).toBe('overview')
    expect(toTabId(undefined)).toBe('overview')
    expect(toTabId('notifications')).toBe('in-app')
    expect(toTabId('queue')).toBe('queue')
  })
})
