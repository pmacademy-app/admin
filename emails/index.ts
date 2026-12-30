import React from 'react'
import { WelcomeEmail } from './templates/auth/Welcome'
import { VerifyEmail } from './templates/auth/VerifyEmail'
import { PasswordReset } from './templates/auth/PasswordReset'
import { ModuleCompletedEmail } from './templates/learning/ModuleCompleted'
import { CapstoneReviewedEmail } from './templates/learning/CapstoneReviewed'
import { WeeklyRecap } from './templates/learning/WeeklyRecap'
import { DailyReminder } from './templates/learning/DailyReminder'
import { BadgeEarnedEmail } from './templates/achievement/BadgeEarned'
import { LevelUpEmail } from './templates/achievement/LevelUp'
import { CertificateEarned } from './templates/achievement/CertificateEarned'
import { PortfolioPublished } from './templates/achievement/PortfolioPublished'
import { FellowGranted } from './templates/achievement/FellowGranted'
import { CapstonePublished } from './templates/achievement/CapstonePublished'
import { ProofNudgeEmail } from './templates/nudges/ProofNudge'
import { LifecycleEmail } from './templates/lifecycle/LifecycleEmail'
import { LifecycleFollowUpEmail } from './templates/lifecycle/LifecycleFollowUpEmail'
import { CampaignEmail } from './templates/marketing/CampaignEmail'
import { ContactAutoReply } from './templates/contact/ContactAutoReply'
import { DirectMessageEmail } from './templates/admin/DirectMessage'
import { OwnerDailySummaryEmail } from './templates/admin/OwnerDailySummary'
import { BRAND } from '@/lib/brand'
import { fillWeeklyText, WEEKLY_TEXT_SETTING } from '@/lib/growth/weekly-email-text'
import { isWeeklyEmail } from '@/lib/growth/weekly-emails'

type TemplateEntry = {
  component: React.ComponentType<Record<string, unknown>>
  subjectLine: string
  /** Variables the template works out for itself; they win over what the caller passed. */
  derive?: (variables: Record<string, unknown>) => Record<string, unknown>
}

const followUp = (sequence: string, subjectLine: string): TemplateEntry => ({
  component: LifecycleFollowUpEmail as unknown as React.ComponentType<Record<string, unknown>>,
  subjectLine,
  derive: () => ({ sequence }),
})

/** A weekly email, whose subject is made from its own content. */
const weekly = (sequence: string, subject: (variables: Record<string, unknown>) => string): TemplateEntry => ({
  ...followUp(sequence, '{{weeklySubject}}'),
  derive: (variables) => ({ sequence, weeklySubject: subject(variables) }),
})

export const EMAIL_TEMPLATE_MAP: Record<string, TemplateEntry> = {
  // Critical Auth (Always On - Direct / Hook)
  'auth.verify_email': {
    component: VerifyEmail,
    subjectLine: `Confirm your ${BRAND.shortName} email address`,
  },
  'auth.password_reset': {
    component: PasswordReset,
    subjectLine: `Reset your ${BRAND.company} password`,
  },
  // Dedicated key for the Settings → Security → Change Email confirmation link.
  // Kept separate from 'auth.verify_email' (used by signup) so an admin-edited
  // custom version of one can never affect the other.
  'auth.email_change_verify': {
    component: VerifyEmail,
    subjectLine: `Confirm an email change on ${BRAND.shortName}`,
    derive: () => ({ isEmailChange: true }),
  },

  // Direct Admin Messages
  'admin.direct_message': {
    component: DirectMessageEmail,
    subjectLine: '{{subject}}',
  },

  // Optional Transactional Automations
  'auth.welcome': {
    component: WelcomeEmail,
    subjectLine: `Welcome to ${BRAND.company}!`,
  },
  'learning.module_complete': {
    component: ModuleCompletedEmail,
    subjectLine: 'You finished {{moduleName}}',
  },
  'learning.capstone_reviewed': {
    component: CapstoneReviewedEmail as unknown as React.ComponentType<Record<string, unknown>>,
    subjectLine: 'Your capstone review for {{moduleName}} is ready',
  },
  'achievement.badge_earned': {
    component: BadgeEarnedEmail,
    subjectLine: 'You earned the {{badgeName}} badge',
  },
  'achievement.level_up': {
    component: LevelUpEmail,
    subjectLine: 'You reached level {{newLevel}}',
  },
  'achievement.certificate': {
    component: CertificateEarned,
    subjectLine: `Your ${BRAND.company} certificate is ready`,
  },
  'achievement.portfolio_published': {
    component: PortfolioPublished,
    subjectLine: 'Your portfolio is live',
  },
  'achievement.fellow_granted': {
    component: FellowGranted,
    subjectLine: `You're now a ${BRAND.company} PM Fellow`,
  },
  'achievement.capstone_published': {
    component: CapstonePublished,
    subjectLine: 'Your capstone is published',
  },
  // Growth R5 B6/B7 proof nudges (one component; the nudge variable picks the copy).
  'nudge.portfolio_ready': {
    component: ProofNudgeEmail,
    subjectLine: 'Your portfolio is ready to share',
  },
  'nudge.fellow_eligible': {
    component: ProofNudgeEmail,
    subjectLine: 'You qualify for PM Fellow',
  },

  // Scheduled Digests & Reminders
  'learning.weekly_recap': {
    component: WeeklyRecap,
    subjectLine: `Your week on ${BRAND.company}`,
  },
  'learning.daily_reminder': {
    component: DailyReminder,
    subjectLine: 'Your flashcards are ready to review',
  },

  // Phase 1.5 — Lifecycle reactivation sequences. Growth R5 B10 moved them off the
  // generic WelcomeEmail onto LifecycleEmail: per-sequence copy, and the learner's own
  // next proof step on the two comeback sequences. The distinct keys keep each sequence
  // independently toggleable, idempotent, and measurable in `email_queue`.
  'lifecycle.d1_never_started': {
    component: LifecycleEmail,
    subjectLine: `Ready to start your first lesson on ${BRAND.shortName}?`,
  },
  'lifecycle.d3_never_started': {
    component: LifecycleEmail,
    subjectLine: `Your first lesson is waiting on ${BRAND.shortName}`,
  },
  'lifecycle.d3_started_not_finished': {
    component: LifecycleEmail,
    subjectLine: `Pick up where you left off on ${BRAND.shortName}`,
  },
  'lifecycle.streak_broken': {
    component: LifecycleEmail,
    subjectLine: 'Start a new streak with one lesson',
  },
  'lifecycle.streak_at_risk': {
    component: LifecycleEmail,
    subjectLine: 'One lesson today keeps your streak',
  },
  'lifecycle.d7_never_started': {
    component: LifecycleEmail,
    subjectLine: 'Start with just one lesson',
  },
  'lifecycle.d14_never_started': {
    component: LifecycleEmail,
    subjectLine: 'Build product work you can show',
  },
  'lifecycle.d30_never_started': {
    component: LifecycleEmail,
    subjectLine: 'One last note about your first lesson',
  },

  'lifecycle.freeze_used': followUp('lifecycle.freeze_used', 'Your streak freeze has you covered'),
  'lifecycle.d60_quiet': followUp('lifecycle.d60_quiet', 'It has been a while'),
  'lifecycle.d90_quiet': followUp('lifecycle.d90_quiet', `Your ${BRAND.shortName} account is still here`),
  'lifecycle.lesson_below_70': followUp('lifecycle.lesson_below_70', 'Give that quiz another try'),
  'lifecycle.capstone_draft': followUp('lifecycle.capstone_draft', 'Your capstone draft is waiting'),
  'lifecycle.capstone_changes': followUp('lifecycle.capstone_changes', 'Your capstone review asks for changes'),
  'lifecycle.next_module': followUp('lifecycle.next_module', 'Your next module is ready'),
  'lifecycle.certificate_followup': followUp('lifecycle.certificate_followup', 'Add your certificate to LinkedIn'),
  'lifecycle.weekly_digest': weekly('lifecycle.weekly_digest', ({ posts }) =>
    (Array.isArray(posts) && posts[0]?.title) || `This week on ${BRAND.shortName}`),
  'lifecycle.weekly_next_lesson': weekly('lifecycle.weekly_next_lesson', ({ lessonTitle }) =>
    lessonTitle ? `Your next lesson: ${lessonTitle}` : 'Your next lesson is ready'),
  'lifecycle.weekly_interview_question': weekly('lifecycle.weekly_interview_question', ({ lessonTitle }) =>
    lessonTitle ? `An interview question on ${lessonTitle}` : 'One interview question for you'),
  'lifecycle.weekly_where_you_stopped': weekly('lifecycle.weekly_where_you_stopped', ({ lessonTitle }) =>
    lessonTitle ? `Next up for you: ${lessonTitle}` : 'Where you stopped'),
  'lifecycle.weekly_capstone_brief': weekly('lifecycle.weekly_capstone_brief', ({ capstoneTitle }) =>
    capstoneTitle ? `A capstone brief: ${capstoneTitle}` : 'A capstone brief to read'),
  'lifecycle.weekly_finished_work': weekly('lifecycle.weekly_finished_work', ({ moduleTitle }) =>
    moduleTitle ? `A finished ${moduleTitle} capstone to read` : 'A finished capstone to read'),
  'lifecycle.weekly_framework': weekly('lifecycle.weekly_framework', ({ frameworkTitle }) =>
    frameworkTitle ? `One framework: ${frameworkTitle}` : 'One framework to keep'),
  'lifecycle.weekly_quiz_question': weekly('lifecycle.weekly_quiz_question', ({ lessonTitle }) =>
    lessonTitle ? `Quiz question: ${lessonTitle}` : 'One quiz question for you'),
  'lifecycle.weekly_whats_new': weekly('lifecycle.weekly_whats_new', () => `What is new on ${BRAND.shortName}`),
  'lifecycle.weekly_keep_writing': weekly('lifecycle.weekly_keep_writing', () => 'Should we keep writing?'),

  'marketing.campaign': {
    component: CampaignEmail as unknown as React.ComponentType<Record<string, unknown>>,
    subjectLine: '{{subject}}',
    derive: ({ subject, heading }) => ({ subject: subject || heading || `A note from ${BRAND.shortName}` }),
  },

  'contact.auto_reply': {
    component: ContactAutoReply as React.ComponentType<Record<string, unknown>>,
    subjectLine: 'We got your message',
  },

  // Internal mail to the owner, never to learners.
  'owner.daily_summary': {
    component: OwnerDailySummaryEmail as unknown as React.ComponentType<Record<string, unknown>>,
    subjectLine: `${BRAND.company} daily summary`,
  },
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * How an interpolated value is made safe for where it lands.
 *
 *  - `text`: a plain-text body. Inserted as is.
 *  - `html`: an HTML body. HTML-escaped, so a learner-controlled value such as a
 *    display name cannot inject markup or links into a published template. URL
 *    variables (`appUrl`, `resetUrl`, ...) keep working inside `href="{{resetUrl}}"`:
 *    the browser decodes `&amp;` back to `&` in an attribute value, and an escaped `"`
 *    cannot close the attribute.
 *  - `subject`: a header line. CR/LF and other control characters become a space so a
 *    value cannot start a new header or split the subject.
 */
export type InterpolationContext = 'text' | 'html' | 'subject'

export function escapeHtmlValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function toSafeValue(raw: string, context: InterpolationContext): string {
  if (context === 'html') return escapeHtmlValue(raw)
  if (context === 'subject') return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ')
  return raw
}

/**
 * Interpolates `{{variableName}}` placeholders in a string.
 *
 * Pass `'html'` for an HTML body and `'subject'` for a subject line; the default
 * `'text'` inserts values unchanged and is only for plain-text bodies.
 */
export function interpolateVariables(
  template: string,
  variables: Record<string, unknown>,
  context: InterpolationContext = 'text'
): string {
  if (!template) return ''
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    if (key in variables && variables[key] !== undefined && variables[key] !== null) {
      return toSafeValue(String(variables[key]), context)
    }
    return ''
  })
}

/** What the owner changed in one weekly email. The original text goes out when it cannot be read. */
async function readWeeklyText(templateKey: string): Promise<unknown> {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return null
  try {
    const { createServiceRoleClient } = await import('@/lib/supabase')
    const { data, error } = await createServiceRoleClient()
      .from('system_settings')
      .select('value')
      .eq('key', WEEKLY_TEXT_SETTING)
      .maybeSingle()
    if (error) throw error
    return (data?.value as Record<string, unknown> | null)?.[templateKey]
  } catch (err) {
    console.warn(`[renderEmailTemplate] Original text used for '${templateKey}':`, err)
    return null
  }
}

/**
 * Renders an email template with published database version precedence.
 * Precedence:
 * 1. Published version from `notification_template_versions` (if exists and status === 'published')
 *    — this is the ONLY path for admin-created custom HTML templates, which have
 *    no static component in EMAIL_TEMPLATE_MAP.
 * 2. Static React Email component from `EMAIL_TEMPLATE_MAP` (fallback for built-in
 *    transactional/lifecycle templates that ship in code).
 */
export async function renderEmailTemplate(
  templateKey: string,
  variables: Record<string, unknown>
): Promise<{ html: string; text: string; subject: string }> {
  const entry = EMAIL_TEMPLATE_MAP[templateKey]
  if (entry?.derive) variables = { ...variables, ...entry.derive(variables) }

  // A weekly email is different for each learner, so only its words can be changed, never its HTML.
  // `weeklyText` is text the admin panel previews before it is saved.
  const isWeekly = isWeeklyEmail(templateKey)
  if (isWeekly) {
    const customText = fillWeeklyText(templateKey, variables.weeklyText ?? (await readWeeklyText(templateKey)), variables)
    variables = { ...variables, customText, ...(customText.subject ? { weeklySubject: customText.subject } : {}) }
  }

  // 1. Check for a published custom version in the database. Checked BEFORE
  // requiring a static entry so admin-created templates (which only ever exist
  // in the database) can be rendered too — bypassed in test env to preserve
  // unit test fetch mocks.
  if (!isWeekly && !process.env.VITEST && process.env.NODE_ENV !== 'test') {
    try {
      const { createServiceRoleClient } = await import('@/lib/supabase')
      const supabase = createServiceRoleClient()
      const { data: tpl } = await supabase
        .from('notification_templates')
        .select('id')
        .eq('template_key', templateKey)
        .maybeSingle()

      if (tpl?.id) {
        const { data: publishedVersion } = await supabase
          .from('notification_template_versions')
          .select('subject_line, body_html, body_text')
          .eq('template_id', tpl.id)
          .eq('status', 'published')
          .order('version', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (publishedVersion && publishedVersion.body_html?.trim()) {
          const rawSubject = publishedVersion.subject_line || entry?.subjectLine || 'Update from Prodily'
          const subject = interpolateVariables(rawSubject, variables, 'subject')
          const interpolatedHtml = interpolateVariables(publishedVersion.body_html, variables, 'html')
          const html = interpolatedHtml.startsWith('<!DOCTYPE') ? interpolatedHtml : `<!DOCTYPE html>${interpolatedHtml}`
          const text = publishedVersion.body_text
            ? interpolateVariables(publishedVersion.body_text, variables)
            : stripHtmlToPlainText(interpolatedHtml)

          return { html, text, subject }
        }
      }
    } catch (err) {
      // Database lookup failed — gracefully fall back to static component
      console.warn(`[renderEmailTemplate] Fallback to static component for '${templateKey}':`, err)
    }
  }

  // 2. Default / Static React Email Component Fallback
  if (!entry) {
    throw new Error(`Email template '${templateKey}' has no published version and is not registered in EMAIL_TEMPLATE_MAP.`)
  }

  const Component = entry.component
  const element = React.createElement(Component, variables)
  const { renderToStaticMarkup } = await import('react-dom/server')
  const rawHtml = renderToStaticMarkup(element)
  const html = `<!DOCTYPE html>${rawHtml}`
  const text = stripHtmlToPlainText(rawHtml)
  const subject = interpolateVariables(entry.subjectLine, variables, 'subject')

  return { html, text, subject }
}
