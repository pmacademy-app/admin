/**
 * The weekly email to learners quiet for 30 days or more: ten kinds in rotation, one a week.
 * Pure and import free, so the queue rules (lanes, frequency cap, segments) can share the list.
 */
export const WEEKLY_EMAIL_KEYS = [
  'lifecycle.weekly_digest',
  'lifecycle.weekly_next_lesson',
  'lifecycle.weekly_interview_question',
  'lifecycle.weekly_where_you_stopped',
  'lifecycle.weekly_capstone_brief',
  'lifecycle.weekly_finished_work',
  'lifecycle.weekly_framework',
  'lifecycle.weekly_quiz_question',
  'lifecycle.weekly_whats_new',
  'lifecycle.weekly_keep_writing',
] as const

export type WeeklyEmailKey = (typeof WEEKLY_EMAIL_KEYS)[number]

export function isWeeklyEmail(key: string): key is WeeklyEmailKey {
  return (WEEKLY_EMAIL_KEYS as readonly string[]).includes(key)
}

export type EmailPace = 'weekly' | 'fewer' | 'stopped'

/** Weekly emails with no click and no study before they slow down. */
const UNANSWERED_LIMIT = 10
const SLOW_DAYS = 21

/** Least days between two weekly emails: 0 is every week, null is never. */
export function minDaysBetween(pace: string, unanswered: number): number | null {
  if (pace === 'stopped') return null
  return pace === 'fewer' || unanswered >= UNANSWERED_LIMIT ? SLOW_DAYS : 0
}

export function userHash(userId: string): number {
  let hash = 0
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash
}

/**
 * The first of `kinds` that fits and was not had this round, going up from the learner's own start
 * number. When all that fit were had, a new round begins. `build` answers null for "does not fit".
 */
export async function pickWeekly<T>(
  userId: string,
  state: { had: string[]; round: number },
  offset: number,
  kinds: readonly WeeklyEmailKey[],
  build: (key: WeeklyEmailKey, round: number) => Promise<T | null>
): Promise<{ key: WeeklyEmailKey; value: T; had: string[]; round: number } | null> {
  const start = userHash(userId) + offset
  const order = WEEKLY_EMAIL_KEYS.map((_, i) => WEEKLY_EMAIL_KEYS[(start + i) % WEEKLY_EMAIL_KEYS.length]).filter((key) =>
    kinds.includes(key)
  )
  for (const { had, round } of [state, { had: [] as string[], round: state.round + 1 }]) {
    for (const key of order) {
      if (had.includes(key)) continue
      const value = await build(key, round)
      if (value !== null) return { key, value, had: [...had, key], round }
    }
  }
  return null
}

export function stripMarkdown(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`]|^#+\s*|(?<![a-z0-9])_|_(?![a-z0-9])/gim, '')
    .replace(/\s*\u2014\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Words that only make sense next to the lesson, and unfilled [placeholders]. */
const NEEDS_THE_LESSON = /\b(this|these|our|above|below|earlier|lesson|section)\b|\bthat (product|scenario|case|company|team|example)\b|case study|\[/i

export function standsAlone(text: string): boolean {
  return text.length > 0 && !NEEDS_THE_LESSON.test(text)
}
