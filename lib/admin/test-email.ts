/**
 * A test email to an address the admin types in. It uses sample data and goes out directly,
 * not through the learner email queue.
 */
import { interpolateVariables, renderEmailTemplate, stripHtmlToPlainText } from '@/emails'
import { RouteError } from '@/lib/api/with-route'
import { sendEmail } from '@/lib/email'
import type { WeeklyText } from '@/lib/growth/weekly-email-text'
import { createServiceRoleClient } from '@/lib/supabase'
import type { CampaignContent } from './campaign'
import type { RecordAudit } from './comms-route'
import { sanitizeEmailHtml } from './sanitize-email-html'
import { sampleVariablesFor } from './template-variables'

export interface TestEmailInput {
  templateKey: string
  toEmail: string
  /** Unsaved text from the editor. Without `bodyHtml` the saved template is used. */
  subjectLine?: string
  bodyHtml?: string
  bodyText?: string
  variables?: Record<string, unknown>
  /** The text of a campaign. */
  content?: CampaignContent
  /** The words of a weekly email. Without it the saved ones are used. */
  weeklyText?: WeeklyText
}

async function assertNotSuppressed(email: string): Promise<void> {
  const { data, error } = await createServiceRoleClient()
    .from('email_suppressions')
    .select('id')
    .eq('email', email)
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[test-email] Suppression check failed:', error.message)
    throw new RouteError(503, 'CHECK_FAILED', 'Not sent: could not check whether this address accepts email. Try again in a minute.')
  }
  if (data) {
    throw new RouteError(409, 'RECIPIENT_SUPPRESSED', 'Not sent: this address is blocked, or it unsubscribed or bounced. Use another address.')
  }
}

/** The email with sample data, the way a test and a preview show it. */
export async function renderWithSampleData(
  input: Omit<TestEmailInput, 'toEmail'>
): Promise<{ subject: string; html: string; text: string }> {
  // A campaign without a button must not show the example one.
  const campaign = input.content && { buttonLabel: undefined, buttonUrl: undefined, ...input.content }
  const variables = { ...sampleVariablesFor(input.templateKey), ...campaign, ...input.variables, ...(input.weeklyText && { weeklyText: input.weeklyText }) }
  if (!input.bodyHtml?.trim()) return renderEmailTemplate(input.templateKey, variables)

  // Unsaved text skips the cleaning that happens on save, so it is cleaned here.
  const html = `<!DOCTYPE html>${interpolateVariables(sanitizeEmailHtml(input.bodyHtml), variables, 'html')}`
  return {
    subject: interpolateVariables(input.subjectLine || 'Test email', variables, 'subject'),
    html,
    text: input.bodyText ? interpolateVariables(input.bodyText, variables) : stripHtmlToPlainText(html),
  }
}

export async function sendTestEmail(input: TestEmailInput, recordAudit: RecordAudit): Promise<{ id: string | null }> {
  const toEmail = input.toEmail.trim().toLowerCase()
  await assertNotSuppressed(toEmail)
  const { subject, html, text } = await renderWithSampleData({ ...input, variables: { ...input.variables, email: toEmail } })
  await recordAudit({ recipient: toEmail, templateKey: input.templateKey })

  const result = await sendEmail({ to: toEmail, subject: `[Test] ${subject}`, html, text })
  if (!result.success) throw new Error(result.error || 'The test email was not sent.')
  return { id: result.id ?? null }
}
