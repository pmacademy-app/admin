import { z } from 'zod'

import type { AdminUserFilters } from './types'

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, 'This date does not exist.')

const templateKey = z.string().trim().min(1).max(120)
const optionIds = z.array(z.string().trim().min(1).max(80)).max(50)
const days = z.number().int().min(1).max(3650)

/** Most people a hand-picked list may hold. */
export const MAX_PICKED_PEOPLE = 1000

/**
 * The audience of a broadcast or an in-app notification. Strict: a misspelled filter would be
 * ignored by the query and the message would go to more people than the admin chose.
 */
export const audienceFiltersSchema = z
  .strictObject(
    {
      verification: z.enum(['verified', 'unverified']),
      role: z.enum(['admin', 'learner']),
      activity: z.enum(['active', 'inactive']),
      progress: z.enum(['none', 'started', 'completed']),
      minLevel: z.number().int().min(1).max(1000),
      joinedFrom: day,
      joinedTo: day,
      activeFrom: day,
      activeTo: day,
      sort: z.enum(['createdAt', 'totalXp', 'level', 'streakDays']),
      sortDir: z.enum(['asc', 'desc']),
      onboardingStatus: z.enum(['completed', 'incomplete']),
      experienceLevels: optionIds,
      goals: optionIds,
      topics: optionIds,
      learningPreference: z.string().trim().min(1).max(80),
      activeLastDays: days,
      inactiveLastDays: days,
      marketingEmailOptIn: z.boolean(),
      excludeIfReceivedTemplate: templateKey,
      onlyIfReceivedTemplate: templateKey,
      excludeBroadcastId: z.uuid(),
      userIds: z
        .array(z.uuid('One of the selected people has an invalid id.'))
        .min(1, 'Select at least one person.')
        .max(MAX_PICKED_PEOPLE, `Select at most ${MAX_PICKED_PEOPLE} people.`),
    } satisfies Record<keyof AdminUserFilters, z.ZodType>,
    { error: (issue) => (issue.code === 'unrecognized_keys' ? 'The audience has a filter this app does not know.' : undefined) }
  )
  .partial()
