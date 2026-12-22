/**
 * What may be sent to a real learner, and with which data.
 *
 * The learner site sends every queued email with its own copy of the code. It drops a template
 * key it does not know, and it fills missing values with sample text, so both are refused here
 * before anything is queued.
 */
import { EMAIL_TEMPLATE_MAP } from '@/emails'
import { RouteError } from '@/lib/api/with-route'
import { AUTOMATION_METADATA, EmailAutomationsService } from '@/lib/notifications/automations/service'
import type { EmailAutomationKey } from '@/lib/notifications/automations/types'
import { createServiceRoleClient } from '@/lib/supabase'
import { extractVariableTokens, TEMPLATE_VARIABLES } from './template-variables'

export const NOT_SENDABLE_REASON = 'The learner site cannot send this template yet.'
export const SUBJECT_OVERRIDE_REASON =
  'A custom subject is not supported: the email goes out with the subject of its template. Clear the custom subject, or edit the template.'

/** Values every send fills in on the server. The caller can never set them. */
export const SERVER_VARIABLES = ['userName', 'email', 'appUrl', 'unsubscribeToken'] as const
/** Also set on the server, but only some templates use them. */
const SERVER_ONLY_VARIABLES = new Set<string>([
  ...SERVER_VARIABLES,
  'verificationUrl',
  'confirmationUrl',
  'resetUrl',
  'nudge',
  'sequence',
])

/** The values a broadcast has for each person. The learner site sends scheduled ones with these. */
const BROADCAST_VARIABLES = ['userName', 'appUrl', 'unsubscribeToken']

export interface TemplateRequirements {
  required: string[]
  optional: string[]
}

export function isSendableTemplate(key: string): boolean {
  return AUTOMATION_METADATA.some((item) => item.key === key)
}

export function assertSendableTemplate(key: string): void {
  if (!isSendableTemplate(key)) {
    throw new RouteError(409, 'TEMPLATE_NOT_SENDABLE', NOT_SENDABLE_REASON, { templateKey: key })
  }
}

export interface PublishedVersion {
  subject_line: string | null
  body_html: string | null
  body_text: string | null
}

/** What a template needs, given its published version if it has one. Null for an unknown template. */
export function requirementsOf(key: string, published: PublishedVersion | null): TemplateRequirements | null {
  if (published?.body_html?.trim()) {
    const text = [published.subject_line, published.body_html, published.body_text].join('\n')
    return { required: extractVariableTokens(text), optional: [] }
  }
  if (!(key in EMAIL_TEMPLATE_MAP)) return null
  const { required, optional = [] } = TEMPLATE_VARIABLES[key] ?? { required: [] }
  return { required, optional }
}

/** What the template needs, or null when there is no such template. Throws on a failed read. */
export async function getTemplateRequirements(key: string): Promise<TemplateRequirements | null> {
  const { data, error } = await createServiceRoleClient()
    .from('notification_templates')
    .select('id')
    .eq('template_key', key)
    .maybeSingle()
  if (error) throw new Error(`The template could not be read: ${error.message}`)
  if (!data) return requirementsOf(key, null)
  const { data: published, error: versionError } = await createServiceRoleClient()
    .from('notification_template_versions')
    .select('subject_line, body_html, body_text')
    .eq('template_id', data.id)
    .eq('status', 'published')
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (versionError) throw new Error(`The template could not be read: ${versionError.message}`)
  return requirementsOf(key, published)
}

const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '')

export function missingVariables(requirements: TemplateRequirements, variables: Record<string, unknown>): string[] {
  return requirements.required.filter((name) => isBlank(variables[name]))
}

function refuseMissing(missing: string[], reason: string): void {
  if (missing.length === 0) return
  throw new RouteError(409, 'MISSING_VARIABLES', `${reason}: ${missing.join(', ')}.`, { missingVariables: missing })
}

export function assertVariablesComplete(requirements: TemplateRequirements, variables: Record<string, unknown>): void {
  refuseMissing(missingVariables(requirements, variables), 'Not sent. This template still needs a value for')
}

const isLearnerSiteLink = (value: unknown, appUrl: string): boolean => {
  try {
    return new URL(String(value), appUrl).origin === new URL(appUrl).origin
  } catch {
    return false
  }
}

/**
 * Drops the values the caller may not set and refuses names the template does not use and links
 * to other sites, so a request can never replace a sign-in link or point a learner elsewhere.
 */
export function acceptCustomVariables(
  requirements: TemplateRequirements,
  custom: Record<string, unknown>,
  appUrl: string
): Record<string, unknown> {
  const declared = new Set([...requirements.required, ...requirements.optional])
  const accepted = Object.entries(custom).filter(([name]) => !SERVER_ONLY_VARIABLES.has(name))
  const unknown = accepted.map(([name]) => name).filter((name) => !declared.has(name))
  if (unknown.length > 0) {
    throw new RouteError(400, 'UNKNOWN_VARIABLES', `This template does not use: ${unknown.join(', ')}.`, {
      unknownVariables: unknown,
    })
  }
  const foreign = accepted.filter(([name, value]) => /url$/i.test(name) && !isBlank(value) && !isLearnerSiteLink(value, appUrl))
  if (foreign.length > 0) {
    const names = foreign.map(([name]) => name)
    throw new RouteError(400, 'INVALID_LINK', `Links must go to ${appUrl}. Check: ${names.join(', ')}.`, { invalidLinks: names })
  }
  return Object.fromEntries(accepted)
}

/** Values that follow from the template itself. */
export function derivedVariables(key: string, appUrl: string, custom: Record<string, unknown>): Record<string, unknown> {
  if (key.startsWith('nudge.')) return { nudge: key.slice('nudge.'.length) }
  if (key.startsWith('lifecycle.')) return { sequence: key }
  if (key === 'achievement.certificate' && typeof custom.certificateCode === 'string') {
    return { verificationUrl: `${appUrl}/verify/${encodeURIComponent(custom.certificateCode)}` }
  }
  return {}
}

/** Refuses while all email is paused or this email is switched off: nothing would be queued. */
export async function assertEmailSwitchedOn(key: string): Promise<void> {
  if (AUTOMATION_METADATA.find((item) => item.key === key)?.isCritical) return
  if (await EmailAutomationsService.isGlobalPauseActive()) {
    throw new RouteError(409, 'EMAIL_PAUSED', 'All learner email is paused. Turn it back on under Automations, then try again.')
  }
  if (!(await EmailAutomationsService.isAutomationEnabled(key as EmailAutomationKey))) {
    throw new RouteError(409, 'EMAIL_SWITCHED_OFF', 'This email is switched off. Turn it on under Automations, then try again.', {
      templateKey: key,
    })
  }
}

export function assertNoSubjectOverride(subject: string | null | undefined): void {
  if (subject?.trim()) throw new RouteError(409, 'SUBJECT_OVERRIDE_UNSUPPORTED', SUBJECT_OVERRIDE_REASON)
}

const missingForBroadcast = ({ required }: TemplateRequirements) =>
  required.filter((name) => !BROADCAST_VARIABLES.includes(name))

export const canBroadcastTemplate = (key: string, requirements: TemplateRequirements): boolean =>
  isSendableTemplate(key) && missingForBroadcast(requirements).length === 0

/** Everything that must hold before a broadcast is scheduled or sent. */
export async function assertBroadcastTemplate(broadcast: {
  template_key: string
  subject_override: string | null
}): Promise<void> {
  assertSendableTemplate(broadcast.template_key)
  assertNoSubjectOverride(broadcast.subject_override)
  const requirements = await getTemplateRequirements(broadcast.template_key)
  if (!requirements) {
    throw new RouteError(409, 'TEMPLATE_NOT_SENDABLE', 'This template no longer exists. Pick another one.')
  }
  refuseMissing(missingForBroadcast(requirements), 'This template needs values a broadcast cannot fill in for each person')
  await assertEmailSwitchedOn(broadcast.template_key)
}
