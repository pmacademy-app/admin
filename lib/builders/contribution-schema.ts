/**
 * Prodily Builders: the shared contribution contract.
 *
 * One pure module with the contribution types, the statuses and their allowed
 * transitions, the reason rules, the credit preferences and the submit schema. No
 * server-only imports here.
 *
 * Only the admin console uses it today. The web repo has no public form, API route or
 * migration for Builders yet (December 2026), so this is the original and `npm run
 * sync:web` leaves it alone. A form built there has to use the same types and rules, and
 * the CHECK constraints and status RPC of its migration have to repeat the type, status,
 * credit and transition lists.
 */
import { z } from 'zod'

// ─── Contribution types ────────────────────────────────────────────────────────

export const CONTRIBUTION_TYPES = [
  'ideas_features',
  'prds_documentation',
  'design_experience',
  'feedback_testing',
  'research_insights',
] as const

export type ContributionType = (typeof CONTRIBUTION_TYPES)[number]

export const CONTRIBUTION_TYPE_LABELS: Record<ContributionType, string> = {
  ideas_features: 'Ideas & Features',
  prds_documentation: 'PRDs & Documentation',
  design_experience: 'Design & Experience',
  feedback_testing: 'Feedback & Testing',
  research_insights: 'Research & Insights',
}

// ─── Statuses and transitions ──────────────────────────────────────────────────

/**
 * Six statuses (owner decision 2 of the plan: the 9-status version was cut to 6).
 * Nothing returns to `new`, nothing is deleted, and `shipped` is terminal.
 */
export const CONTRIBUTION_STATUSES = [
  'new',
  'under_review',
  'needs_info',
  'accepted',
  'shipped',
  'closed',
] as const

export type ContributionStatus = (typeof CONTRIBUTION_STATUSES)[number]

export const CONTRIBUTION_STATUS_LABELS: Record<ContributionStatus, string> = {
  new: 'New',
  under_review: 'Under review',
  needs_info: 'Needs more info',
  accepted: 'Accepted',
  shipped: 'Shipped',
  closed: 'Closed',
}

export const CONTRIBUTION_TRANSITIONS: Record<ContributionStatus, readonly ContributionStatus[]> = {
  new: ['under_review', 'needs_info', 'accepted', 'closed'],
  under_review: ['needs_info', 'accepted', 'closed'],
  needs_info: ['under_review', 'closed'],
  accepted: ['shipped', 'closed'],
  shipped: [],
  // Reopen.
  closed: ['under_review'],
}

export function isAllowedTransition(from: ContributionStatus, to: ContributionStatus): boolean {
  return CONTRIBUTION_TRANSITIONS[from].includes(to)
}

/** A status change that must carry a written reason (stored as `decision_reason`). */
export function transitionNeedsReason(from: ContributionStatus, to: ContributionStatus): boolean {
  return to === 'needs_info' || to === 'closed' || (from === 'closed' && to === 'under_review')
}

/** A status change that must carry an outcome note (stored as `outcome_note`). */
export function transitionNeedsOutcome(to: ContributionStatus): boolean {
  return to === 'shipped'
}

export function isContributionStatus(value: unknown): value is ContributionStatus {
  return typeof value === 'string' && (CONTRIBUTION_STATUSES as readonly string[]).includes(value)
}

export function isContributionType(value: unknown): value is ContributionType {
  return typeof value === 'string' && (CONTRIBUTION_TYPES as readonly string[]).includes(value)
}

// ─── Credit preference ─────────────────────────────────────────────────────────

/**
 * How the contributor would like to be credited if their work is used. This is a
 * preference, not permission to publish: any public credit still needs the team to
 * confirm with the contributor first.
 */
export const CREDIT_PREFERENCES = ['ask_first', 'name', 'name_and_linkedin', 'anonymous'] as const

export type CreditPreference = (typeof CREDIT_PREFERENCES)[number]

export const CREDIT_PREFERENCE_LABELS: Record<CreditPreference, string> = {
  ask_first: 'Ask me before crediting me',
  name: 'Credit me by name',
  name_and_linkedin: 'Credit me by name with my LinkedIn',
  anonymous: 'Keep me anonymous',
}

// ─── Reference ─────────────────────────────────────────────────────────────────

/** Crockford base32 without I, L, O and U, so a reference reads aloud cleanly. */
export const REFERENCE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const REFERENCE_PATTERN = /^PB-[0-9A-HJKMNP-TV-Z]{6}$/

// ─── Limits ────────────────────────────────────────────────────────────────────

export const CONTRIBUTION_LIMITS = {
  nameMax: 100,
  emailMax: 254,
  titleMax: 150,
  descriptionMin: 20,
  descriptionMax: 5000,
  linkMax: 500,
  linksMax: 3,
  reasonMax: 2000,
  noteMax: 4000,
} as const

// ─── Sanitising helpers ────────────────────────────────────────────────────────

/** Strips control characters except tab and newline, then trims. */
export function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
}

/** Same as stripControlChars, and also folds newlines: for one-line fields. */
export function cleanSingleLine(value: string): string {
  return stripControlChars(value).replace(/\s+/g, ' ')
}

/** True for an https URL with a host and no username or password in it. */
export function isSafeHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password
  } catch {
    return false
  }
}

/** True for an https URL on linkedin.com or one of its subdomains. */
export function isLinkedInUrl(value: string): boolean {
  if (!isSafeHttpsUrl(value)) return false
  const host = new URL(value).hostname.toLowerCase()
  return host === 'linkedin.com' || host.endsWith('.linkedin.com')
}

// ─── Submit schema ─────────────────────────────────────────────────────────────

const singleLine = (max: number, requiredMessage: string, maxMessage: string) =>
  z
    .string({ error: requiredMessage })
    .transform(cleanSingleLine)
    .pipe(z.string().min(1, requiredMessage).max(max, maxMessage))

const optionalUrl = z
  .string()
  .max(CONTRIBUTION_LIMITS.linkMax, `Links must be ${CONTRIBUTION_LIMITS.linkMax} characters or fewer.`)
  .transform((v) => stripControlChars(v))

/**
 * What a public form sends to create a contribution. The route for it does not exist yet.
 * `website` is the honeypot: real visitors never see it, so it must stay empty.
 */
export const contributionSubmitSchema = z
  .object({
    name: singleLine(CONTRIBUTION_LIMITS.nameMax, 'Please enter your name.', 'Name must be 100 characters or fewer.'),
    email: z
      .string({ error: 'Please enter your email address.' })
      .transform((v) => stripControlChars(v).toLowerCase())
      .pipe(
        z
          .email('Please enter a valid email address.')
          .max(CONTRIBUTION_LIMITS.emailMax, 'Email must be 254 characters or fewer.'),
      ),
    contributionType: z.enum(CONTRIBUTION_TYPES, { error: 'Please choose a contribution type.' }),
    title: singleLine(CONTRIBUTION_LIMITS.titleMax, 'Please add a title.', 'Title must be 150 characters or fewer.'),
    description: z
      .string({ error: 'Please describe your contribution.' })
      .transform(stripControlChars)
      .pipe(
        z
          .string()
          .min(
            CONTRIBUTION_LIMITS.descriptionMin,
            `Please write at least ${CONTRIBUTION_LIMITS.descriptionMin} characters.`,
          )
          .max(
            CONTRIBUTION_LIMITS.descriptionMax,
            `Description must be ${CONTRIBUTION_LIMITS.descriptionMax} characters or fewer.`,
          ),
      ),
    links: z
      .array(optionalUrl)
      .max(CONTRIBUTION_LIMITS.linksMax, `Add up to ${CONTRIBUTION_LIMITS.linksMax} links.`)
      .default([])
      .transform((links) => links.filter((l) => l.length > 0))
      .refine((links) => links.every(isSafeHttpsUrl), {
        message: 'Links must start with https:// and be a full web address.',
      }),
    linkedinUrl: optionalUrl
      .optional()
      .transform((v) => (v ? v : undefined))
      .refine((v) => v === undefined || isLinkedInUrl(v), {
        message: 'Please enter a linkedin.com profile link starting with https://.',
      }),
    creditPreference: z.enum(CREDIT_PREFERENCES).default('ask_first'),
    acceptTerms: z.literal(true, { error: 'Please accept the contribution terms to continue.' }),
    submissionKey: z.uuid('Please refresh the page and try again.'),
    turnstileToken: z.string().max(4096).optional(),
    website: z.string().max(500).optional(),
  })
  .strict()

/** What the form holds before parsing (zod input) and what the route gets (output). */
export type ContributionSubmitInput = z.input<typeof contributionSubmitSchema>
export type ContributionSubmit = z.output<typeof contributionSubmitSchema>

// ─── Admin request schemas ─────────────────────────────────────────────────────

export const contributionStatusChangeSchema = z
  .object({
    expectedStatus: z.enum(CONTRIBUTION_STATUSES),
    toStatus: z.enum(CONTRIBUTION_STATUSES),
    reason: z
      .string()
      .transform(stripControlChars)
      .pipe(z.string().max(CONTRIBUTION_LIMITS.reasonMax))
      .optional(),
    outcomeNote: z
      .string()
      .transform(stripControlChars)
      .pipe(z.string().max(CONTRIBUTION_LIMITS.reasonMax))
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!isAllowedTransition(value.expectedStatus, value.toStatus)) {
      ctx.addIssue({
        code: 'custom',
        path: ['toStatus'],
        message: `A contribution cannot move from ${CONTRIBUTION_STATUS_LABELS[value.expectedStatus]} to ${CONTRIBUTION_STATUS_LABELS[value.toStatus]}.`,
      })
      return
    }
    if (transitionNeedsReason(value.expectedStatus, value.toStatus) && !value.reason) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Please add a reason for this change.' })
    }
    if (transitionNeedsOutcome(value.toStatus) && !value.outcomeNote) {
      ctx.addIssue({ code: 'custom', path: ['outcomeNote'], message: 'Please add a short note on what shipped.' })
    }
  })

export type ContributionStatusChange = z.output<typeof contributionStatusChangeSchema>

export const contributionNoteSchema = z
  .object({
    body: z
      .string({ error: 'Please write a note.' })
      .transform(stripControlChars)
      .pipe(
        z
          .string()
          .min(1, 'Please write a note.')
          .max(CONTRIBUTION_LIMITS.noteMax, `Notes must be ${CONTRIBUTION_LIMITS.noteMax} characters or fewer.`),
      ),
  })
  .strict()

// ─── Shared row shapes ─────────────────────────────────────────────────────────

export interface BuilderContributionRow {
  id: string
  reference: string
  user_id: string | null
  name: string
  email: string
  linkedin_url: string | null
  contribution_type: ContributionType
  title: string
  description: string
  links: string[]
  status: ContributionStatus
  credit_preference: CreditPreference
  terms_version: string
  terms_accepted_at: string
  decision_reason: string | null
  outcome_note: string | null
  first_reviewed_at: string | null
  status_changed_at: string
  closed_at: string | null
  created_at: string
  updated_at: string
}

export type BuilderContributionEventKind = 'submitted' | 'status_change' | 'note'

export interface BuilderContributionEventRow {
  id: string
  contribution_id: string
  kind: BuilderContributionEventKind
  from_status: ContributionStatus | null
  to_status: ContributionStatus | null
  body: string | null
  actor_id: string | null
  actor_email: string | null
  created_at: string
}
