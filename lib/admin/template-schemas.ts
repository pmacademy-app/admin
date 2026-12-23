import { z } from 'zod'

const text = (missing: string, max: number, tooLong: string) =>
  z.string({ error: missing }).trim().min(1, missing).max(max, tooLong)

const content = {
  subjectLine: text('Add a subject line.', 300, 'The subject line can have at most 300 characters.'),
  bodyHtml: text('Add the HTML of the email.', 200_000, 'This template is too long.'),
  bodyText: z.string().max(100_000, 'The plain text is too long.').optional(),
}

export const createTemplateSchema = z.object({
  ...content,
  key: text('Add a template key.', 120, 'The template key can have at most 120 characters.')
    .regex(/^[a-z0-9_.-]+$/i, 'Use only letters, numbers, dots, hyphens and underscores in the template key.')
    .transform((key) => key.toLowerCase()),
  name: z.string().trim().max(200).optional(),
  category: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((category) => category || 'Custom'),
})

export const saveTemplateSchema = z.object({
  ...content,
  status: z.enum(['draft', 'published']).default('published'),
  /** The version the text is based on, 0 for the built-in text. */
  expectedVersion: z.number().int().min(0).optional(),
})

export const pauseTemplateSchema = z.object({ paused: z.boolean('paused boolean field is required') })
