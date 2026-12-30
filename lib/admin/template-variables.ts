/**
 * Email template variable catalog + pure helpers.
 *
 * Deliberately isomorphic (no server-only imports) so it can be shared by
 * BOTH the server-side communications service (preview/test-send rendering)
 * AND the client-side template editor (variable picker, validation) —
 * previously the editor kept its own separate, slightly-drifted copy of the
 * sample variables, which this file eliminates as the single source of truth.
 */
import { BRAND } from '@/lib/brand'

export interface AdminTemplateVariable {
  name: string
  description: string
  sample: string
}

/** Sample values used for preview rendering and admin test sends. */
export const TEMPLATE_SAMPLE_VARIABLES: Record<string, unknown> = {
  userName: 'Aditya',
  email: 'aditya@example.com',
  confirmationUrl: `${BRAND.siteUrl}/api/auth/callback?token_hash=test_token_hash&type=signup`,
  resetUrl: `${BRAND.siteUrl}/reset-password?token=test_reset_token`,
  verificationUrl: `${BRAND.siteUrl}/verify/PMA-2026-TEST01`,
  moduleName: 'Product Strategy & Vision',
  moduleSlug: 'product-strategy',
  badgeName: 'Visionary Strategist',
  badgeDescription: 'Completed the Product Strategy module',
  badgeIcon: '🏅',
  newLevel: 5,
  levelTitle: 'Senior Product Manager',
  totalXp: 1250,
  certificateCode: 'PMA-2026-TEST01',
  portfolioUrl: `${BRAND.siteUrl}/p/aditya`,
  weeklyXp: 450,
  lessonsCompleted: 8,
  streakDays: 12,
  currentStreak: 12,
  dueCount: 5,
  daysStudiedThisWeek: 5,
  lessonsCompletedThisWeek: 8,
  xpEarnedThisWeek: 450,
  appUrl: BRAND.siteUrl,
  lessonTitle: 'What is Product Management?',
  lessonUrl: `${BRAND.siteUrl}/academy`,
  posts: [{ title: 'A blog post title', url: `${BRAND.siteUrl}/blog`, excerpt: 'One line about the post.' }],
  capstoneTitle: 'A capstone title',
  capstoneUrl: `${BRAND.siteUrl}/capstones`,
  moduleTitle: 'Foundations',
  nextModuleTitle: 'Product Discovery',
  nextModuleUrl: `${BRAND.siteUrl}/academy`,
  certificateTitle: 'Foundations',
  linkedInUrl: 'https://www.linkedin.com/profile/add',
  question: 'How would you find out why users stop at sign-up?',
  options: ['Ask five of them', 'Add a tooltip', 'Change the button color', 'Launch and see'],
  doneCount: 3,
  tagline: 'Turn numbers and quotes into one clear problem.',
  estimatedHours: '2 to 3 hrs',
  workUrl: `${BRAND.siteUrl}/p/aditya`,
  frameworkTitle: 'Kano Model',
  whenToUse: 'Use it to sort features by how much they please users.',
  frameworkUrl: `${BRAND.siteUrl}/frameworks`,
  entries: [{ title: 'Something new', url: BRAND.siteUrl, excerpt: 'One line about it.' }],
}

const CAMPAIGN_SAMPLE = {
  subject: `A note from ${BRAND.shortName}`,
  heading: 'Something new this week',
  message: 'This is where your message goes.\n\nA blank line starts a new paragraph.',
  buttonLabel: 'Open Prodily',
  buttonUrl: BRAND.siteUrl,
}

/** The sample values for one template. Templates that share a component pick their text by `sequence` or `nudge`. */
export const sampleVariablesFor = (templateKey: string): Record<string, unknown> => ({
  ...TEMPLATE_SAMPLE_VARIABLES,
  ...(templateKey.startsWith('lifecycle.') && { sequence: templateKey }),
  ...(templateKey.startsWith('nudge.') && { nudge: templateKey.slice('nudge.'.length) }),
  // With a token its pace buttons show. The links do nothing in an example.
  ...(templateKey === 'lifecycle.weekly_keep_writing' && { unsubscribeToken: 'example' }),
  ...(templateKey === 'marketing.campaign' && CAMPAIGN_SAMPLE),
  ...(templateKey === 'owner.daily_summary' && {
    date: 'Monday, 4 January',
    needsYou: [{ label: 'Capstones to review', count: 2, url: '' }],
    yesterday: [{ label: 'New signups', value: 6 }],
  }),
})

/** Curated catalog of variables available to email templates. */
export const TEMPLATE_VARIABLE_CATALOG: AdminTemplateVariable[] = [
  { name: 'userName', description: 'Recipient display name', sample: 'Aditya' },
  { name: 'email', description: 'Recipient email address', sample: 'aditya@example.com' },
  { name: 'appUrl', description: 'Application base URL', sample: BRAND.siteUrl },
  { name: 'confirmationUrl', description: 'Email verification link', sample: `${BRAND.siteUrl}/api/auth/callback?token_hash=…` },
  { name: 'resetUrl', description: 'Password reset link', sample: `${BRAND.siteUrl}/reset-password?token=…` },
  { name: 'verificationUrl', description: 'Certificate verification link', sample: `${BRAND.siteUrl}/verify/PMA-2026-…` },
  { name: 'moduleName', description: 'Completed module name', sample: 'Product Strategy & Vision' },
  { name: 'moduleSlug', description: 'Module URL slug', sample: 'product-strategy' },
  { name: 'badgeName', description: 'Earned badge name', sample: 'Visionary Strategist' },
  { name: 'badgeDescription', description: 'Earned badge description', sample: 'Completed the strategy module' },
  { name: 'newLevel', description: 'New XP level reached', sample: '5' },
  { name: 'levelTitle', description: 'Level title', sample: 'Senior Product Manager' },
  { name: 'certificateCode', description: 'Certificate credential ID', sample: 'PMA-2026-TEST01' },
  { name: 'portfolioUrl', description: 'Public portfolio URL', sample: `${BRAND.siteUrl}/p/aditya` },
  { name: 'weeklyXp', description: 'XP earned this week', sample: '450' },
  { name: 'lessonsCompleted', description: 'Lessons completed this week', sample: '8' },
  { name: 'streakDays', description: 'Current streak length', sample: '12' },
  { name: 'currentStreak', description: 'Current streak length', sample: '12' },
  { name: 'dueCount', description: 'Flashcards due for review', sample: '5' },
  { name: 'totalXp', description: 'Cumulative XP', sample: '1250' },
  { name: 'daysStudiedThisWeek', description: 'Days studied this week', sample: '5' },
  { name: 'lessonsCompletedThisWeek', description: 'Lessons completed this week', sample: '8' },
  { name: 'xpEarnedThisWeek', description: 'XP earned this week', sample: '450' },
  { name: 'question', description: 'Interview or quiz question', sample: 'How would you find out why users stop at sign-up?' },
  { name: 'doneCount', description: 'Lessons finished so far', sample: '3' },
  { name: 'tagline', description: 'Capstone brief in one line', sample: 'Turn numbers and quotes into one clear problem.' },
  { name: 'estimatedHours', description: 'Time a capstone takes', sample: '2 to 3 hrs' },
  { name: 'workUrl', description: 'Link to a public finished capstone', sample: `${BRAND.siteUrl}/p/aditya` },
  { name: 'frameworkTitle', description: 'Framework name', sample: 'Kano Model' },
  { name: 'whenToUse', description: 'When to use the framework', sample: 'Use it to sort features.' },
  { name: 'frameworkUrl', description: 'Link to the framework', sample: `${BRAND.siteUrl}/frameworks` },
  { name: 'unsubscribeToken', description: 'Per-recipient unsubscribe token', sample: '…' },
]

/**
 * What each built-in template needs. The components fall back to sample text ("5 cards due",
 * a made-up certificate code) when a value is missing, so a real send without them would mail
 * invented facts. `required` values must be supplied; `optional` ones may be left out.
 */
export const TEMPLATE_VARIABLES: Record<string, { required: string[]; optional?: string[] }> = {
  'auth.verify_email': { required: ['verificationUrl'] },
  'auth.email_change_verify': { required: ['verificationUrl'] },
  'auth.password_reset': { required: ['resetUrl'] },
  'auth.welcome': { required: [] },
  'admin.direct_message': { required: ['subject', 'messageBody'], optional: ['actionLabel', 'actionUrl'] },
  'learning.module_complete': { required: ['moduleName', 'moduleSlug'] },
  'learning.capstone_reviewed': { required: ['moduleName', 'moduleSlug', 'action'], optional: ['feedback'] },
  'learning.weekly_recap': {
    required: ['lessonsCompletedThisWeek', 'xpEarnedThisWeek', 'currentStreak', 'daysStudiedThisWeek'],
  },
  'learning.daily_reminder': { required: ['currentStreak', 'longestStreak', 'dueCount'] },
  'achievement.badge_earned': { required: ['badgeName', 'badgeDescription'], optional: ['badgeIcon', 'portfolioUrl'] },
  'achievement.level_up': { required: ['newLevel', 'levelTitle', 'totalXp'] },
  'achievement.certificate': { required: ['certificateCode', 'verificationUrl'] },
  'achievement.portfolio_published': { required: ['portfolioUrl'] },
  'achievement.fellow_granted': { required: ['portfolioUrl'] },
  'achievement.capstone_published': {
    required: ['moduleTitle'],
    optional: ['capstoneTitle', 'portfolioUrl', 'casePageUrl', 'capstoneUrl'],
  },
  'nudge.portfolio_ready': { required: ['nudge', 'ctaUrl'], optional: ['isReminder'] },
  'nudge.fellow_eligible': { required: ['nudge', 'ctaUrl'], optional: ['isReminder'] },
  'marketing.campaign': { required: ['subject', 'heading', 'message'], optional: ['buttonLabel', 'buttonUrl'] },
  'lifecycle.d1_never_started': { required: [] },
  'lifecycle.d3_never_started': { required: ['sequence'] },
  'lifecycle.d7_never_started': { required: ['sequence'] },
  'lifecycle.d14_never_started': { required: ['sequence'] },
  'lifecycle.d30_never_started': { required: ['sequence'] },
  'lifecycle.streak_at_risk': { required: ['sequence', 'currentStreak'], optional: ['lessonTitle', 'lessonUrl'] },
  'owner.daily_summary': { required: ['date', 'needsYou', 'yesterday'], optional: ['problems', 'week', 'adminUrl'] },
  'lifecycle.freeze_used': { required: ['currentStreak'], optional: ['lessonTitle', 'lessonUrl'] },
  'lifecycle.d60_quiet': { required: ['posts'] },
  'lifecycle.d90_quiet': { required: ['posts'] },
  'lifecycle.lesson_below_70': { required: ['lessonTitle', 'lessonUrl'] },
  'lifecycle.capstone_draft': { required: ['capstoneTitle', 'capstoneUrl'] },
  'lifecycle.capstone_changes': { required: ['capstoneTitle', 'capstoneUrl'] },
  'lifecycle.next_module': { required: ['moduleTitle', 'nextModuleTitle', 'nextModuleUrl'] },
  'lifecycle.certificate_followup': {
    required: ['certificateTitle', 'linkedInUrl', 'verificationUrl'],
    optional: ['inviteUrl', 'testimonialUrl'],
  },
  'lifecycle.weekly_digest': { required: ['posts', 'lessonTitle', 'lessonUrl'] },
  'lifecycle.weekly_next_lesson': { required: ['lessonTitle', 'lessonUrl'] },
  'lifecycle.weekly_interview_question': { required: ['lessonTitle', 'lessonUrl', 'question'] },
  'lifecycle.weekly_where_you_stopped': { required: ['lessonTitle', 'lessonUrl', 'doneCount'] },
  'lifecycle.weekly_capstone_brief': { required: ['capstoneTitle', 'capstoneUrl', 'tagline', 'estimatedHours'] },
  'lifecycle.weekly_finished_work': { required: ['moduleTitle', 'workUrl'] },
  'lifecycle.weekly_framework': { required: ['frameworkTitle', 'whenToUse', 'frameworkUrl'] },
  'lifecycle.weekly_quiz_question': { required: ['lessonTitle', 'lessonUrl', 'question', 'options'] },
  'lifecycle.weekly_whats_new': { required: ['entries'] },
  'lifecycle.weekly_keep_writing': { required: [] },
  'contact.auto_reply': { required: [] },
  'lifecycle.d3_started_not_finished': { required: ['sequence'], optional: ['proofStepText', 'proofStepUrl'] },
  'lifecycle.streak_broken': { required: ['sequence'], optional: ['proofStepText', 'proofStepUrl'] },
}

const VARIABLE_TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g

/** Extracts every `{{variableName}}` token referenced in a string (subject or HTML body). */
export function extractVariableTokens(text: string): string[] {
  if (!text) return []
  const found = new Set<string>()
  let match: RegExpExecArray | null
  const pattern = new RegExp(VARIABLE_TOKEN_PATTERN)
  while ((match = pattern.exec(text)) !== null) {
    found.add(match[1])
  }
  return [...found]
}

/**
 * Returns variable names referenced in `text` that are NOT in `knownNames` —
 * i.e. likely typos or variables the notification system has no data source
 * for. Used to warn admins before they save/publish/send a template.
 */
export function findUnknownVariables(text: string, knownNames: string[]): string[] {
  const known = new Set(knownNames)
  return extractVariableTokens(text).filter((name) => !known.has(name))
}
