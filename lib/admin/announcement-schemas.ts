import { z } from 'zod'

import { listFilter, uuidSchema } from './route-params'

/** The form sends an empty string or null while nothing is filled in. */
const emptyToNull = (value: unknown) => (typeof value === 'string' ? value.trim() || null : value)

const isoDate = z.preprocess(emptyToNull, z.iso.datetime({ offset: true, error: 'Use a valid date and time.' }).nullable())
const optionalId = z.preprocess(emptyToNull, uuidSchema.nullable())
const status = z.enum(['draft', 'scheduled', 'active', 'paused', 'expired'], 'That status does not exist.')

const fields = z.object({
  title: z.string({ error: 'Add a title.' }).trim().min(1, 'Add a title.').max(200, 'The title can have at most 200 characters.'),
  content: z.string({ error: 'Add a message.' }).trim().min(1, 'Add a message.').max(5000, 'The message can have at most 5000 characters.'),
  type: z.enum(['info', 'warning', 'critical', 'success'], 'That type does not exist.'),
  status,
  targetAudience: z.enum(['all', 'cohort', 'individual'], 'That audience does not exist.'),
  targetCohortId: optionalId,
  targetUserId: optionalId,
  // A page on the learner site, or a full https link. Anything else could run a script.
  linkUrl: z.preprocess(
    emptyToNull,
    z
      .string()
      .max(500, 'The link can have at most 500 characters.')
      .regex(/^(\/(?![/\\])|https:\/\/)/i, 'The link must start with / or https://')
      .nullable()
  ),
  linkText: z.preprocess(emptyToNull, z.string().max(80, 'The link text can have at most 80 characters.').nullable()),
  scheduledAt: isoDate,
  expiresAt: isoDate,
  dismissible: z.boolean(),
  priority: z.number().int().min(1, 'The priority goes from 1 to 100.').max(100, 'The priority goes from 1 to 100.'),
})

export const createAnnouncementSchema = fields.partial().required({ title: true, content: true })
export const updateAnnouncementSchema = fields.partial()
export type AnnouncementInput = z.infer<typeof updateAnnouncementSchema>

export const pauseAnnouncementSchema = z.object({ paused: z.boolean().default(true) })

export const announcementListQuery = z.object({
  status: listFilter(status),
  search: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).catch(50),
  offset: z.coerce.number().int().min(0).catch(0),
})
