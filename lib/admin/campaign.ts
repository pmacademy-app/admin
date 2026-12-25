/**
 * A campaign: an email the admin writes in the panel. Safe to import in the browser, so the form
 * and the routes follow the same rules.
 */
import { z } from 'zod'

export const CAMPAIGN_TEMPLATE = 'marketing.campaign'

export type Repeat = 'weekly' | 'monthly'

export const REPEAT_TEXT: Record<Repeat, string> = { weekly: 'every week', monthly: 'every month' }

const text = (name: string, max: number) =>
  z.string().trim().min(1, `Write ${name}.`).max(max, `Use at most ${max} characters.`)

export const campaignContentSchema = z
  .strictObject({
    subject: text('a subject', 150),
    heading: text('a heading', 120),
    message: text('a message', 5000),
    buttonLabel: text('a button label', 40).optional(),
    buttonUrl: z
      .url({ protocol: /^https$/, error: 'Use a full link that starts with https://' })
      .max(2000, 'This link is too long.')
      .optional(),
  })
  .superRefine((value, context) => {
    if (Boolean(value.buttonLabel) === Boolean(value.buttonUrl)) return
    context.addIssue({
      code: 'custom',
      path: [value.buttonLabel ? 'buttonUrl' : 'buttonLabel'],
      message: value.buttonLabel ? 'Add the link of the button, or clear the label.' : 'Add the button label, or clear the link.',
    })
  })

export type CampaignContent = z.infer<typeof campaignContentSchema>
