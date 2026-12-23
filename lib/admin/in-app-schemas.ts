import { z } from 'zod'

import { audienceFiltersSchema } from './audience-filter-schema'
import { uuidSchema } from './route-params'

/** An id the form may send as null, or as an empty string while nothing is picked. */
const optionalId = z.preprocess((value) => (value === '' ? null : value), uuidSchema.nullish()).transform((id) => id ?? null)

const isoDate = z.iso.datetime({ offset: true, error: 'Use a valid date and time.' })

/** A page on the learner site, or a full https link. Anything else could run a script. */
const actionUrl = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || null : value),
  z
    .string()
    .max(300, 'The link can have at most 300 characters.')
    .regex(/^(\/(?![/\\])|https:\/\/)/i, 'The link must start with / or https://')
    .nullish()
)

/** Who gets it. Shared by the count, the sample and the send, so they always agree. */
export const inAppTargetSchema = z.object({
  audience: z.enum(['all', 'individual', 'cohort', 'filtered']).default('all'),
  targetUserId: optionalId,
  targetCohortId: optionalId,
  recipientFilters: audienceFiltersSchema.default({}),
})

const content = {
  title: z.string({ error: 'Add a title.' }).trim().min(1, 'Add a title.').max(150, 'The title can have at most 150 characters.'),
  body: z.string({ error: 'Add a message.' }).trim().min(1, 'Add a message.').max(2000, 'The message can have at most 2000 characters.'),
  category: z.enum(['announcement', 'learning', 'achievements', 'product_updates', 'security', 'marketing']),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
}

export const createInAppSchema = inAppTargetSchema
  .extend({
    ...content,
    category: content.category.default('announcement'),
    priority: content.priority.default('medium'),
    actionUrl,
    scheduledAt: isoDate.nullish(),
    expiresAt: isoDate.nullish(),
    status: z.enum(['draft', 'scheduled', 'sending']).default('draft'),
    expectedCount: z.number().int().min(0).optional(),
    idempotencyKey: z.string().trim().min(8).max(200).optional(),
  })
  .refine((input) => input.audience !== 'individual' || input.targetUserId, 'Pick the person who should get it.')
  .refine((input) => input.audience !== 'cohort' || input.targetCohortId, 'Pick the cohort that should get it.')
  .refine((input) => (input.status === 'scheduled') === Boolean(input.scheduledAt), {
    error: (issue) =>
      (issue.input as { scheduledAt?: unknown }).scheduledAt
        ? 'A date was set, but the notification is not marked as scheduled.'
        : 'Pick a date and time to schedule it.',
  })

export const updateInAppSchema = z
  .object({
    ...content,
    actionUrl,
    audience: z.enum(['all', 'individual', 'cohort', 'filtered']),
    targetUserId: uuidSchema.nullable(),
    targetCohortId: uuidSchema.nullable(),
    recipientFilters: audienceFiltersSchema,
    scheduledAt: isoDate.nullable(),
    expiresAt: isoDate.nullable(),
    expectedCount: z.number().int().min(0),
    expectedUpdatedAt: isoDate,
  })
  .partial()
