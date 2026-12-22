import { z } from 'zod'

import type { SettingsSectionKey } from './types'

/**
 * What the settings API accepts.
 *
 * The forms send their whole section back, including fields they do not show and values saved
 * before these limits existed. So only what the admin changed is checked: a new value must be
 * known and in range, and an old one never blocks saving something else. What counts as changed
 * is measured against `baseline`, the section as the form loaded it, when the form sends it, and
 * against the stored settings otherwise.
 */

export type EditableSettingsSection = Exclude<SettingsSectionKey, 'feature-flags'>

const whole = (label: string, min: number, max: number) => {
  const error = `${label} must be a whole number from ${min} to ${max}.`
  return z.number({ error }).int(error).min(min, error).max(max, error)
}
const onOff = (label: string) => z.boolean({ error: `${label} must be on or off.` })
const text = (label: string, max: number) => {
  const error = `${label} must be 1 to ${max} characters.`
  return z.string({ error }).trim().min(1, error).max(max, error)
}
const email = (label: string) => z.email({ error: `${label} must be an email address.` })
const clock = (label: string) =>
  z.string({ error: `${label} must be a time.` }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${label} must be a time, like 09:00.`)

const onboardingOption = z.object({
  id: z.string().trim().regex(/^[a-z0-9_-]{1,64}$/i, 'An option id may use letters, numbers, - and _ only.'),
  label: text('Each option label', 120),
  description: z.string().trim().max(300, 'Keep option descriptions under 300 characters.').optional(),
  badge: z.string().trim().max(40, 'Keep option badges under 40 characters.').optional(),
  icon: z.string().trim().max(40).optional(),
  enabled: z.boolean().optional(),
  recommendedModule: z.string().trim().max(100).optional(),
})

const optionList = (label: string) =>
  z
    .array(onboardingOption)
    .max(20, `${label} can have at most 20 options.`)
    .refine((options) => options.some((option) => option.enabled !== false), `Keep at least one ${label.toLowerCase()} option on.`)
    .refine(
      (options) => new Set(options.map((option) => option.id)).size === options.length,
      `Two ${label.toLowerCase()} options have the same id.`
    )

const SECTION_FIELDS = {
  product: {
    siteName: text('Site name', 100),
    siteDescription: text('Site description', 300),
    contactEmail: email('Contact email'),
    maintenanceMode: onOff('Maintenance mode'),
    allowSignups: onOff('Allow sign-ups'),
    requireEmailVerification: onOff('Email verification'),
    sessionTimeoutMinutes: whole('Session timeout', 5, 525_600),
  },
  learning: {
    xpPerLessonComplete: whole('XP for reading a lesson', 1, 1000),
    xpPerQuizPass: whole('XP per correct quiz answer', 1, 1000),
    xpPerFlashcardReview: whole('XP per flashcard review', 1, 100),
    xpPerReflection: whole('XP per reflection', 1, 500),
    xpQuizPerfectBonus: whole('Perfect quiz bonus', 0, 1000),
    xpPerCapstoneSubmitted: whole('XP per capstone submitted', 1, 10_000),
    xpStreakBaseReward: whole('Daily streak XP', 1, 1000),
    xpReferralReward: whole('XP per referral', 1, 10_000),
    streakFreezeEnabled: onOff('Streak freeze'),
    streakFreezeCostXp: whole('Streak freeze cost', 0, 10_000),
    certificateAutoIssue: onOff('Automatic certificates'),
    certificateExpiryDays: whole('Certificate expiry', 1, 36_500).nullable(),
    lessonCompletionRequiredForProgress: onOff('Lesson completion required'),
    quizPassThreshold: whole('Quiz pass mark', 0, 100),
  },
  email: {
    fromName: text('Sender name', 100),
    fromEmail: email('Sender email'),
    replyToEmail: email('Reply-to email'),
    dailySendLimit: whole('Daily send limit', 10, 1000),
    hourlySendLimit: whole('Hourly send limit', 1, 1000),
    retryFailedEmails: onOff('Retry failed emails'),
    maxRetryAttempts: whole('Retry attempts', 0, 10),
    retryDelayMinutes: whole('Retry delay', 1, 1440),
  },
  notifications: {
    dailyReminderEnabled: onOff('Daily reminder'),
    dailyReminderTime: clock('Daily reminder time'),
    inactivityReminderDays: whole('Inactivity reminder', 1, 365),
    weeklyRecapEnabled: onOff('Weekly recap'),
    weeklyRecapDay: whole('Weekly recap day', 0, 6),
    weeklyRecapTime: clock('Weekly recap time'),
    defaultInAppEnabled: onOff('In-app notifications'),
    defaultEmailEnabled: onOff('Email notifications'),
  },
  onboarding: {
    enabled: onOff('Onboarding screen'),
    // Older groups may still be stored next to the two that are used, and are kept.
    fieldOptions: z
      .object({ goal: optionList('Goal').optional(), experience_level: optionList('Experience level').optional() })
      .catchall(z.array(onboardingOption).max(50)),
  },
} satisfies Record<EditableSettingsSection, z.ZodRawShape>

/**
 * Stored settings that neither site reads: changing one has no effect. The console hides or
 * marks them. Checked against both repositories on 23 December 2026.
 */
export const UNUSED_SETTING_KEYS: Record<EditableSettingsSection, readonly string[]> = {
  product: ['siteName', 'siteDescription', 'contactEmail', 'sessionTimeoutMinutes'],
  learning: [
    'streakFreezeEnabled',
    'streakFreezeCostXp',
    'certificateAutoIssue',
    'certificateExpiryDays',
    'lessonCompletionRequiredForProgress',
    'quizPassThreshold',
  ],
  email: ['fromName', 'fromEmail', 'replyToEmail', 'hourlySendLimit', 'retryFailedEmails', 'maxRetryAttempts'],
  notifications: Object.keys(SECTION_FIELDS.notifications),
  onboarding: ['enabled'],
}

/** Set by the server and echoed by the forms. Not settings, so never checked or compared. */
const SERVER_KEYS = new Set(['xpFormVersion', 'xpSettingsVersion', 'resendApiKeyConfigured'])

/** The database stores the keys of an object in its own order, a form in the order it was built. */
const sortKeys = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value

/** Values are plain JSON, straight from the database or a request body. */
const isSame = (a: unknown, b: unknown) => JSON.stringify(a, sortKeys) === JSON.stringify(b, sortKeys)

export interface SettingsDiff {
  [key: string]: { from: unknown; to: unknown }
}

/** Every setting that has a different value in `after`. */
export function diffSettings(before: object, after: object): SettingsDiff {
  const from = before as Record<string, unknown>
  const to = after as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(to)
      .filter((key) => !SERVER_KEYS.has(key) && !isSame(from[key], to[key]))
      .map((key) => [key, { from: from[key] ?? null, to: to[key] }])
  )
}

/** A section as it is now, and its version. `updatedAt` is null when it was never saved. */
export interface LoadedSettings<T extends object = object> {
  data: T
  updatedAt: string | null
}

const expectationSchema = z.object({
  baseline: z.record(z.string(), z.unknown(), { error: 'baseline must be the settings as they were loaded.' }).optional(),
  expectedUpdatedAt: z.iso
    .datetime({ offset: true, error: 'expectedUpdatedAt must be the updatedAt the settings were loaded with.' })
    .nullable()
    .optional(),
})

/** What the form knew when it was loaded. With both, `baseline` decides. */
export type SettingsExpectation = z.infer<typeof expectationSchema>

const instant = (value: string | null) => (value === null ? null : Date.parse(value))

/**
 * Whether saving `change` would undo something another admin saved after the form was loaded.
 * With a baseline that is one of the same settings, now with a third value. With only the
 * version it is any save of the section.
 */
export function isOvertaken(
  stored: LoadedSettings,
  change: object,
  { baseline, expectedUpdatedAt }: SettingsExpectation
): boolean {
  if (!baseline) return expectedUpdatedAt !== undefined && instant(expectedUpdatedAt) !== instant(stored.updatedAt)
  const changedByOthers = diffSettings({ ...stored.data, ...baseline }, stored.data)
  return Object.entries(change).some(([key, value]) => key in changedByOthers && !isSame(value, changedByOthers[key].to))
}

export type ParsedSettingsChange =
  | { ok: true; change: Record<string, unknown>; expected: SettingsExpectation }
  | { ok: false; error: string }

/**
 * Checks a request body: the settings, and optionally `baseline` or `expectedUpdatedAt`. `change`
 * holds only the new values, plus `xpFormVersion`, which tells the save that the form was loaded
 * from the current XP values.
 */
export function parseSettingsChange(
  section: EditableSettingsSection,
  body: unknown,
  current: object
): ParsedSettingsChange {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Send the settings to change as an object.' }
  }
  const { baseline, expectedUpdatedAt, ...settings } = body as Record<string, unknown>
  const expectation = expectationSchema.safeParse({ baseline, expectedUpdatedAt })
  if (!expectation.success) return { ok: false, error: expectation.error.issues[0].message }
  const expected = expectation.data

  const differences = diffSettings({ ...current, ...expected.baseline }, settings)
  const changed = Object.fromEntries(Object.entries(differences).map(([key, { to }]) => [key, to]))
  const parsed = z
    .strictObject(SECTION_FIELDS[section], {
      error: (issue) =>
        issue.code === 'unrecognized_keys' ? `Unknown setting: ${(issue.keys as string[]).join(', ')}.` : undefined,
    })
    .partial()
    .safeParse(changed)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Those settings are not valid.' }

  const { xpFormVersion } = settings
  return { ok: true, change: xpFormVersion === undefined ? parsed.data : { ...parsed.data, xpFormVersion }, expected }
}
