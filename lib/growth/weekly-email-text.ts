import type { WeeklyEmailKey } from './weekly-emails'

/**
 * The words of the ten weekly emails, which the owner can change in the admin panel. Links, blog
 * posts, quiz options and the pace buttons stay automatic. Pure, and the same file in both repos.
 */

/** The `system_settings` row with the changed texts, by template key. */
export const WEEKLY_TEXT_SETTING = 'weekly_email_text'

export const WEEKLY_TEXT_FIELDS = ['subject', 'preview', 'heading', 'body', 'button'] as const
export type WeeklyText = Record<(typeof WEEKLY_TEXT_FIELDS)[number], string>

const TOKENS = {
  name: 'Their name',
  lessonTitle: 'The lesson the button opens',
  lessonsDone: 'How many lessons they finished, such as "3 lessons"',
  postTitle: 'The newest blog post',
  capstoneTitle: 'The capstone',
  tagline: 'One line about the capstone',
  estimatedHours: 'How long the capstone takes',
  moduleTitle: 'The module of the capstone',
  frameworkTitle: 'The framework',
  question: 'The question in this email',
  newsTitle: 'The first thing that is new',
} as const
export type WeeklyToken = keyof typeof TOKENS

interface WeeklyDefault extends WeeklyText {
  tokens: WeeklyToken[]
  /** What the email adds by itself, under the text. */
  automatic: string
}

/** The original texts. A test keeps them equal to what the emails say without any change. */
export const WEEKLY_EMAIL_TEXT: Record<WeeklyEmailKey, WeeklyDefault> = {
  'lifecycle.weekly_digest': {
    subject: '{{postTitle}}',
    preview: 'Something new to read this week',
    heading: '{{postTitle}}',
    body: 'here is what is new on the Prodily blog.',
    button: 'Read the post',
    tokens: ['postTitle'],
    automatic: 'Up to three new blog posts and one lesson to try. The button opens the newest post.',
  },
  'lifecycle.weekly_next_lesson': {
    subject: 'Your next lesson: {{lessonTitle}}',
    preview: 'One lesson, ready when you are',
    heading: '{{lessonTitle}}',
    body: 'your next lesson is "{{lessonTitle}}". It is a good size for one sitting, and your progress is saved.',
    button: 'Open the lesson',
    tokens: ['lessonTitle'],
    automatic: 'The button opens their next unfinished lesson.',
  },
  'lifecycle.weekly_interview_question': {
    subject: 'An interview question on {{lessonTitle}}',
    preview: '{{question}}',
    heading: 'How would you answer this?',
    body: 'here is one interview question from the lesson "{{lessonTitle}}". Give it two minutes and say your answer out loud before you read on.',
    button: 'Read the lesson',
    tokens: ['lessonTitle', 'question'],
    automatic: 'The interview question. The button opens its lesson.',
  },
  'lifecycle.weekly_where_you_stopped': {
    subject: 'Next up for you: {{lessonTitle}}',
    preview: 'Next: {{lessonTitle}}',
    heading: 'Where you stopped',
    body: 'you finished {{lessonsDone}}. Next is "{{lessonTitle}}".',
    button: 'Carry on from here',
    tokens: ['lessonsDone', 'lessonTitle'],
    automatic: 'The button opens the lesson where they stopped.',
  },
  'lifecycle.weekly_capstone_brief': {
    subject: 'A capstone brief: {{capstoneTitle}}',
    preview: '{{tagline}}',
    heading: '{{capstoneTitle}}',
    body: 'here is one capstone brief. {{tagline}} Plan on {{estimatedHours}}. Read it to see how a product task is set up.',
    button: 'Read the brief',
    tokens: ['capstoneTitle', 'tagline', 'estimatedHours'],
    automatic: 'The button opens the brief.',
  },
  'lifecycle.weekly_finished_work': {
    subject: 'A finished {{moduleTitle}} capstone to read',
    preview: 'See how another learner did it',
    heading: 'A finished {{moduleTitle}} capstone',
    body: 'another learner finished this capstone and made it public. Read it and ask yourself what you would do differently.',
    button: 'Read the work',
    tokens: ['moduleTitle'],
    automatic: 'The button opens a public capstone. The email never names the learner who wrote it.',
  },
  'lifecycle.weekly_framework': {
    subject: 'One framework: {{frameworkTitle}}',
    preview: 'When to use it, in a few lines',
    heading: '{{frameworkTitle}}',
    body: 'here is one framework worth keeping.',
    button: 'See a worked example',
    tokens: ['frameworkTitle'],
    automatic: 'When to use the framework. The button opens its page.',
  },
  'lifecycle.weekly_quiz_question': {
    subject: 'Quiz question: {{lessonTitle}}',
    preview: '{{question}}',
    heading: 'One quiz question',
    body: 'pick your answer first, then check it in the lesson "{{lessonTitle}}".',
    button: 'Check my answer',
    tokens: ['lessonTitle', 'question'],
    automatic: 'The quiz question and its options. The button opens the lesson.',
  },
  'lifecycle.weekly_whats_new': {
    subject: 'What is new on Prodily',
    preview: '{{newsTitle}}',
    heading: 'What is new on Prodily',
    body: 'here is what is new since you last studied.',
    button: 'Take a look',
    tokens: ['newsTitle'],
    automatic: 'Up to three new things. The button opens the first one.',
  },
  'lifecycle.weekly_keep_writing': {
    subject: 'Should we keep writing?',
    preview: 'You choose how often',
    heading: 'Should we keep writing?',
    body: 'we send one short email a week while you are away. You choose: keep it weekly, get one every 3 weeks, or stop these. Other emails stay as they are.',
    button: 'Keep sending weekly',
    tokens: [],
    automatic: 'The button keeps the email weekly. Under it are the links "Send fewer, one every 3 weeks" and "Stop these weekly emails".',
  },
}

export const weeklyTokensFor = (key: WeeklyEmailKey): Array<{ token: WeeklyToken; label: string }> =>
  [...WEEKLY_EMAIL_TEXT[key].tokens, 'name' as const].map((token) => ({ token, label: TOKENS[token] }))

const TOKEN_PATTERN = /\{\{\s*(.*?)\s*\}\}/g

/** Names in double braces that this email cannot fill in. */
export function unknownWeeklyTokens(key: WeeklyEmailKey, text: Partial<WeeklyText>): string[] {
  const known = weeklyTokensFor(key).map(({ token }) => token as string)
  const used = WEEKLY_TEXT_FIELDS.flatMap((field) => [...(text[field] ?? '').matchAll(TOKEN_PATTERN)].map((match) => match[1]))
  return [...new Set(used)].filter((name) => !known.includes(name))
}

const firstTitle = (list: unknown) => (Array.isArray(list) ? list[0]?.title : undefined)

function tokenValues(variables: Record<string, unknown>): Record<string, unknown> {
  const done = Number(variables.doneCount) || 0
  return {
    ...variables,
    name: variables.userName || 'Learner',
    lessonsDone: done > 0 ? `${done} ${done === 1 ? 'lesson' : 'lessons'}` : null,
    postTitle: firstTitle(variables.posts),
    newsTitle: firstTitle(variables.entries),
  }
}

/**
 * The changed text with this learner's values. A field is left out, so the original text is used,
 * when it is empty or needs a value this learner does not have.
 */
export function fillWeeklyText(key: WeeklyEmailKey, saved: unknown, variables: Record<string, unknown>): Partial<WeeklyText> {
  if (!saved || typeof saved !== 'object') return {}
  const known = weeklyTokensFor(key).map(({ token }) => token as string)
  const values = tokenValues(variables)
  const filled: Partial<WeeklyText> = {}
  for (const field of WEEKLY_TEXT_FIELDS) {
    const text = (saved as Record<string, unknown>)[field]
    if (typeof text !== 'string' || !text.trim()) continue
    // Without a token the button opens the settings page and keeps nothing.
    if (field === 'button' && key === 'lifecycle.weekly_keep_writing' && !variables.unsubscribeToken) continue
    let isMissing = false
    const value = text.trim().replace(TOKEN_PATTERN, (_, name: string) => {
      const token = known.includes(name) ? values[name] : null
      if (!token) isMissing = true
      return String(token ?? '')
    })
    if (!isMissing) filled[field] = value
  }
  return filled
}
