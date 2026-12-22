/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsWorkspace, type SettingsDataMap } from '@/components/admin/settings/SettingsWorkspace'
import type { AdminFeatureFlag } from '@/lib/admin/feature-flags'
import { SETTING_RANGES } from '@/lib/admin/settings-schema'
import type { SettingsSectionKey } from '@/lib/admin/types'
import { all, button, cleanup, click, deferred, one, render, type } from './helpers/dom'
import { router } from './helpers/live-navigation'

vi.mock('next/navigation', () => import('./helpers/live-navigation'))
const toast = vi.fn()
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))

const flag = (key: AdminFeatureFlag['key'], overrides: Partial<AdminFeatureFlag> = {}): AdminFeatureFlag => ({
  key,
  description: `What ${key} does.`,
  enabled: true,
  hasEffect: true,
  updatedAt: null,
  ...overrides,
})

const data = {
  product: {
    siteName: 'Prodily',
    siteDescription: 'x',
    contactEmail: 'team@example.com',
    maintenanceMode: false,
    allowSignups: true,
    requireEmailVerification: false,
    sessionTimeoutMinutes: 60,
  },
  learning: {
    xpPerLessonComplete: 10,
    xpPerQuizPass: 5,
    xpPerFlashcardReview: 1,
    xpPerReflection: 10,
    xpReferralReward: 50,
    xpQuizPerfectBonus: 5,
    xpPerCapstoneSubmitted: 100,
    xpStreakBaseReward: 5,
    xpFormVersion: 2,
    streakFreezeEnabled: true,
    streakFreezeCostXp: 50,
    certificateAutoIssue: true,
    certificateExpiryDays: null,
    lessonCompletionRequiredForProgress: true,
    quizPassThreshold: 70,
  },
  email: { dailySendLimit: 100, retryDelayMinutes: 30 },
  notifications: {},
  onboarding: { enabled: true },
  'feature-flags': [
    flag('PRODUCT_HUNT_BANNER_ENABLED'),
    flag('EMAIL_ENABLED', { updatedAt: '2026-12-20T09:30:00.000Z' }),
    flag('SCHEDULER_ENABLED', { hasEffect: false }),
  ],
} as unknown as SettingsDataMap

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const refused = (message: string, status: number) => json({ success: false, error: message, code: 'REFUSED' }, status)

const requests: Array<{ method: string; url: string; body: Record<string, unknown> | undefined }> = []
function serve(handler: (method: string, body: Record<string, unknown>) => Response | Promise<Response>) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ method: init?.method ?? 'GET', url, body })
    return handler(init?.method ?? 'GET', body)
  })
}
/** Answers a save the way the server does, for the settings the request changed. */
const saved =
  (before: object, learnerCachePurged = true) =>
  (_method: string, body: Record<string, unknown>) => {
    const changed = Object.keys(body).filter((key) => key !== 'xpFormVersion' && key !== 'baseline')
    const changes = Object.fromEntries(changed.map((key) => [key, body[key]]))
    return json({ success: true, data: { ...before, ...changes }, changed, learnerCachePurged })
  }

const open = (section: string, props: { failedSections?: SettingsSectionKey[] } = {}) => {
  window.history.replaceState(null, '', `/admin/settings?section=${section}`)
  return render(<SettingsWorkspace data={data} {...props} />)
}
const tab = (name: string) => {
  const found = all('[role="tab"]').find((el) => el.textContent?.startsWith(name))
  if (!found) throw new Error(`No tab called "${name}"`)
  return found
}
const field = (label: string) => {
  const element = all<HTMLLabelElement>('label').find((el) => el.textContent?.replace('*', '').trim() === label)
  return document.getElementById(element?.htmlFor ?? '') as HTMLInputElement
}
const errorOf = (control: HTMLElement) =>
  document.getElementById((control.getAttribute('aria-describedby') ?? '').split(' ')[0])?.textContent
const text = () => document.body.textContent ?? ''
const link = (href: string) => {
  const anchor = document.createElement('a')
  anchor.href = href
  document.body.append(anchor)
  return anchor
}

beforeEach(() => {
  requests.length = 0
  toast.mockClear()
  router.push.mockClear()
})
afterEach(async () => {
  await cleanup()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('Settings sections', () => {
  it('opens the section in the address and follows back and forward', async () => {
    await open('learning')
    expect(tab('Learning').getAttribute('aria-selected')).toBe('true')

    await click(tab('Email'))
    expect(window.location.search).toBe('?section=email')
    expect(field('Daily send limit').value).toBe('100')

    await act(async () => {
      window.history.back()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(tab('Learning').getAttribute('aria-selected')).toBe('true')
    expect(field('XP per referral').value).toBe('50')
  })

  it('keeps unsaved edits, also unfinished ones, when switching sections, and marks the tab', async () => {
    await open('learning')
    await type(field('XP per referral'), '75')
    await type(field('XP per reflection'), '')
    await click(tab('Product'))
    expect(tab('Learning').textContent).toContain('Unsaved changes')

    await click(tab('Learning'))
    expect(field('XP per referral').value).toBe('75')
    expect(field('XP per reflection').value).toBe('')
  })

  it('asks before a link leaves the page with unsaved edits', async () => {
    await open('product')
    const away = link('/admin/users')
    away.addEventListener('click', (event) => event.preventDefault())
    await click(away)
    expect(all('[role="alertdialog"]')).toHaveLength(0)

    await click(field('Maintenance mode'))
    await click(away)
    expect(one('[role="alertdialog"]').textContent).toContain('Leave without saving?')
    await click(button('Stay'))
    expect(router.push).not.toHaveBeenCalled()
    expect(field('Maintenance mode').getAttribute('aria-checked')).toBe('true')

    await click(away)
    await click(button('Leave'))
    expect(router.push).toHaveBeenCalledWith('/admin/users')
  })

  it('shows an error instead of an editable form of defaults for a section that could not be read', async () => {
    await open('learning', { failedSections: ['learning'] })
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
    expect(all('button:not([role="tab"])').map((el) => el.textContent)).toEqual(['Try again'])
    expect(all('input')).toHaveLength(0)

    await click(tab('Email'))
    expect(field('Daily send limit').value).toBe('100')
  })

  it('leaves out settings that change nothing, and email verification', async () => {
    await open('product')
    expect(all('[role="switch"]')).toHaveLength(2)
    expect(text()).not.toMatch(/verification/i)
    await click(tab('Learning'))
    expect(all('input')).toHaveLength(8)
    expect(text()).not.toMatch(/freeze|certificate/i)
    await click(tab('Onboarding'))
    expect(text()).not.toMatch(/not used/i)
  })
})

describe('Saving settings', () => {
  it('sends only what changed and says what it was, only after the server confirms', async () => {
    const answer = deferred<Response>()
    serve(() => answer.promise)
    await open('learning')
    await type(field('XP per referral'), '75')
    await click(button('Save changes'))
    expect(requests).toEqual([
      {
        method: 'PATCH',
        url: '/api/admin/settings?section=learning',
        body: { xpReferralReward: 75, xpFormVersion: 2, baseline: data.learning },
      },
    ])
    expect(text()).not.toContain('Saved.')

    await act(async () => answer.resolve(saved(data.learning)('PATCH', { xpReferralReward: 75 })))
    expect(text()).toContain('Saved. Learners get the new value within a minute.')
    expect(text()).toContain('XP per referral: 50 to 75')
    expect(tab('Learning').textContent).not.toContain('Unsaved changes')
  })

  it('says when learners may still see the old value', async () => {
    serve(saved(data.product, false))
    await open('product')
    await click(field('Maintenance mode'))
    await click(button('Save changes'))
    await click(button('Switch on'))
    expect(text()).toContain('Saved. Learners may see the old value for up to 2 minutes.')
    expect(text()).toContain('Maintenance mode: off to on')
  })

  it('keeps the edits and never says saved when the save fails', async () => {
    serve(() => refused('The settings could not be saved.', 500))
    await open('learning')
    await type(field('XP per referral'), '75')
    await click(button('Save changes'))
    expect(one('[role="alert"]').textContent).toContain('The settings could not be saved.')
    expect(text()).not.toContain('Saved.')
    expect(field('XP per referral').value).toBe('75')
    expect(button('Save changes').disabled).toBe(false)
  })

  it('Reset goes back to the last saved value, not to the one the page was loaded with', async () => {
    serve(saved(data.learning))
    await open('learning')
    await type(field('XP per referral'), '75')
    await click(button('Save changes'))
    await type(field('XP per referral'), '90')
    await click(button('Reset'))
    expect(field('XP per referral').value).toBe('75')
    expect(button('Reset').disabled).toBe(true)
  })

  describe('when another admin saved first', () => {
    const theirs = { ...data.learning, xpReferralReward: 60, xpPerReflection: 20 }
    const conflict = () => json({ success: false, code: 'CONFLICT', error: 'Someone else changed these settings.' }, 409)

    async function editIntoConflict() {
      serve((method) => (method === 'PATCH' ? conflict() : json({ success: true, data: theirs, updatedAt: null })))
      await open('learning')
      await type(field('XP per referral'), '75')
      await click(button('Save changes'))
    }

    it('keeps the edits, says what they changed, and saves again on top of it', async () => {
      await editIntoConflict()
      const alert = one('[role="alert"]').textContent
      expect(alert).toContain('Your changes are not saved yet')
      expect(alert).toContain('XP per referral: 50 to 60. You have 75')
      expect(alert).toContain('XP per reflection: 10 to 20')
      expect(field('XP per referral').value).toBe('75')
      expect(field('XP per reflection').value).toBe('20')

      serve(saved(theirs))
      await click(button('Save changes'))
      expect(requests.at(-1)?.body).toEqual({ xpReferralReward: 75, xpFormVersion: 2, baseline: theirs })
      expect(text()).toContain('XP per referral: 60 to 75')
    })

    it('Reset takes over what they saved', async () => {
      await editIntoConflict()
      await click(button('Reset'))
      expect(field('XP per referral').value).toBe('60')
      expect(all('[role="alert"]')).toHaveLength(0)
      expect(button('Save changes').disabled).toBe(true)
    })

    it('passes on what the server said when the newer values cannot be loaded', async () => {
      serve((method) => (method === 'PATCH' ? conflict() : refused('Down.', 500)))
      await open('learning')
      await type(field('XP per referral'), '75')
      await click(button('Save changes'))
      expect(one('[role="alert"]').textContent).toContain('Someone else changed these settings.')
      expect(field('XP per referral').value).toBe('75')
    })
  })
})

describe('Settings that decide who gets in', () => {
  const dialog = () => one('[role="alertdialog"]').textContent
  const isAsking = () => all('[role="alertdialog"]').length > 0

  it('asks before learners are locked out, and Cancel saves nothing', async () => {
    serve(saved(data.product))
    await open('product')
    await click(field('Maintenance mode'))
    expect(isAsking()).toBe(false)
    await click(button('Save changes'))
    expect(dialog()).toContain('Switch on maintenance mode?')
    expect(dialog()).toContain('Every signed-in learner gets a maintenance page instead of the site')
    expect(dialog()).not.toContain('create an account')

    await click(button('Cancel'))
    expect(isAsking()).toBe(false)
    expect(requests).toHaveLength(0)
    expect(field('Maintenance mode').getAttribute('aria-checked')).toBe('true')
    expect(button('Save changes').disabled).toBe(false)

    await click(button('Save changes'))
    await click(button('Switch on'))
    expect(requests.map(({ body }) => body)).toEqual([{ maintenanceMode: true, baseline: data.product }])
    expect(isAsking()).toBe(false)
    expect(text()).toContain('Maintenance mode: off to on')
  })

  it('asks before new sign-ups stop', async () => {
    serve(saved(data.product))
    await open('product')
    await click(field('New sign-ups'))
    await click(button('Save changes'))
    expect(dialog()).toContain('Switch off new sign-ups?')
    expect(dialog()).toContain('Nobody can create an account')
    expect(dialog()).not.toContain('maintenance page')
    await click(button('Switch off'))
    expect(requests.map(({ body }) => body)).toEqual([{ allowSignups: false, baseline: data.product }])
  })

  it('says what both changes do in one question', async () => {
    serve(saved(data.product))
    await open('product')
    await click(field('Maintenance mode'))
    await click(field('New sign-ups'))
    await click(button('Save changes'))
    expect(dialog()).toContain('Every signed-in learner gets a maintenance page')
    expect(dialog()).toContain('Nobody can create an account')
    expect(requests).toHaveLength(0)
    await click(button('Save both'))
    expect(requests).toHaveLength(1)
  })

  it('also asks on the way back', async () => {
    serve(saved(data.product))
    await open('product')
    await click(field('Maintenance mode'))
    await click(button('Save changes'))
    await click(button('Switch on'))
    await click(field('Maintenance mode'))
    await click(button('Save changes'))
    expect(dialog()).toContain('Switch off maintenance mode?')
    expect(dialog()).toContain('Learners can use the site again')
  })

  it('does not ask when no such setting changed', async () => {
    serve(saved(data.learning))
    await open('learning')
    await type(field('XP per referral'), '75')
    await click(button('Save changes'))
    expect(isAsking()).toBe(false)
    expect(requests).toHaveLength(1)
  })

  it('shows on the form why the save failed', async () => {
    serve(() => refused('The settings could not be saved.', 500))
    await open('product')
    await click(field('Maintenance mode'))
    await click(button('Save changes'))
    await click(button('Switch on'))
    expect(isAsking()).toBe(false)
    expect(one('[role="alert"]').textContent).toContain('The settings could not be saved.')
    expect(text()).not.toContain('Saved.')
  })
})

describe('Setting values', () => {
  beforeEach(() => open('learning'))

  it('an empty box is an error, not a 0, and blocks the save', async () => {
    const lesson = field('XP for reading a lesson')
    await type(lesson, '')
    expect(lesson.value).toBe('')
    expect(lesson.getAttribute('aria-invalid')).toBe('true')
    expect(errorOf(lesson)).toBe('XP for reading a lesson must be a whole number from 1 to 1000.')
    expect(button('Save changes').disabled).toBe(true)

    await type(lesson, '15')
    expect(lesson.getAttribute('aria-invalid')).not.toBe('true')
    expect(button('Save changes').disabled).toBe(false)
  })

  it.each([
    ['XP per flashcard review', '101'],
    ['XP per reflection', '501'],
    ['XP for reading a lesson', '1001'],
    ['XP per referral', '10001'],
    ['XP per referral', '0'],
    ['XP per referral', '1.5'],
    ['XP per referral', '-3'],
  ])('refuses what the server would refuse: %s of %s', async (label, value) => {
    await type(field(label), value)
    expect(errorOf(field(label))).toContain('must be a whole number')
    expect(button('Save changes').disabled).toBe(true)
  })

  it('accepts the limits, and 0 for the perfect quiz bonus', async () => {
    await type(field('Perfect quiz bonus'), '0')
    await type(field('XP per capstone submitted'), '10000')
    await type(field('XP per flashcard review'), '100')
    expect(all('[aria-invalid="true"]')).toHaveLength(0)
    expect(button('Save changes').disabled).toBe(false)
  })

  it('gives every number box the limits the server checks', async () => {
    const limits = () => all<HTMLInputElement>('input[type="number"]').map(({ min, max }) => [Number(min), Number(max)])
    const { xpPerFlashcardReview, xpQuizPerfectBonus, dailySendLimit, retryDelayMinutes } = SETTING_RANGES

    expect(limits()).toHaveLength(8)
    expect(field('XP per flashcard review').max).toBe(String(xpPerFlashcardReview.max))
    expect(field('Perfect quiz bonus').min).toBe(String(xpQuizPerfectBonus.min))
    await click(tab('Email'))
    expect(limits()).toEqual([dailySendLimit, retryDelayMinutes].map(({ min, max }) => [min, max]))
  })

  it('typing the saved value again leaves nothing to save', async () => {
    await type(field('XP per referral'), '75')
    await type(field('XP per referral'), '50')
    expect(button('Save changes').disabled).toBe(true)
  })
})

describe('Onboarding choices', () => {
  beforeEach(() => open('onboarding'))

  it('labels every control', () => {
    for (const control of all<HTMLInputElement>('input, textarea, button')) {
      const label = control.labels?.[0]?.textContent || control.getAttribute('aria-label') || control.textContent
      expect(label?.trim(), control.outerHTML).toBeTruthy()
    }
  })

  it('shows the problem next to the field and stops the save', async () => {
    const label = field('Label')
    await type(label, '')
    expect(errorOf(label)).toBe('Each option label must be 1 to 120 characters.')
    expect(button('Save changes').disabled).toBe(true)
  })

  it('does not let the last choice be hidden', async () => {
    for (const choice of all('[role="switch"]')) await click(choice)
    expect(text()).toContain('Keep at least one goal option on.')
    expect(button('Save changes').disabled).toBe(true)
  })

  it('moves a choice and saves the whole list', async () => {
    serve(saved(data.onboarding))
    const second = field('Label').closest('li')!.nextElementSibling!.querySelector('input')!.value
    await click(one(`[aria-label="Move ${second} up"]`))
    expect(field('Label').value).toBe(second)
    await click(button('Save changes'))
    const { fieldOptions } = requests[0].body as { fieldOptions: { goal: Array<{ label: string }> } }
    expect(fieldOptions.goal[0].label).toBe(second)
    expect(text()).toContain('Onboarding choices')
  })
})

describe('Feature flags', () => {
  const banner = () => one('[role="switch"][aria-label="Product Hunt banner"]')

  beforeEach(() => open('feature-flags'))

  it('lists only flags that do something, with the date of the last change', () => {
    expect(all('[role="switch"]')).toHaveLength(2)
    expect(text()).not.toContain('SCHEDULER_ENABLED')
    expect(text()).toContain('Never changed here')
    expect(text()).toContain('Last changed 20 Dec 2026')
  })

  it('asks first, and Cancel changes nothing', async () => {
    serve(() => refused('should not be called', 500))
    await click(banner())
    expect(one('[role="alertdialog"]').textContent).toContain('Switch off Product Hunt banner?')
    await click(button('Cancel'))
    expect(requests).toHaveLength(0)
    expect(banner().getAttribute('aria-checked')).toBe('true')
  })

  it('moves the switch once saved, and still shows it after another section was open', async () => {
    serve((_method, body) =>
      json({ success: true, flag: flag('PRODUCT_HUNT_BANNER_ENABLED', { enabled: body.enabled as boolean }) })
    )
    await click(banner())
    await click(button('Switch off'))
    expect(requests[0].body).toEqual({ key: 'PRODUCT_HUNT_BANNER_ENABLED', enabled: false })
    expect(banner().getAttribute('aria-checked')).toBe('false')
    expect(toast).toHaveBeenCalledWith('Product Hunt banner is off.', 'success')

    await click(tab('Email'))
    await click(tab('Feature flags'))
    expect(banner().getAttribute('aria-checked')).toBe('false')
  })

  it('says why a change was refused and shows what the server has', async () => {
    serve((method) =>
      method === 'PATCH'
        ? refused('Someone else changed the flags at the same time.', 409)
        : json({ success: true, flags: [flag('PRODUCT_HUNT_BANNER_ENABLED', { enabled: true })] })
    )
    await click(banner())
    await click(button('Switch off'))
    expect(one('[role="alertdialog"]').textContent).toContain('Someone else changed the flags at the same time.')
    expect(banner().getAttribute('aria-checked')).toBe('true')
    expect(toast).not.toHaveBeenCalled()
  })
})
