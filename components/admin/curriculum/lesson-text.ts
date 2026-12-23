import { humanizeKey } from '@/lib/admin/format'
import type { AdminLessonType } from '@/lib/admin/types'

export const LESSON_PARTS: Record<AdminLessonType, string> = {
  theory: 'Theory',
  quiz: 'Quiz',
  flashcards: 'Flashcards',
  reflection: 'Reflection',
}

/** "Theory, quiz, flashcards" */
export const lessonContents = (types: AdminLessonType[]) => humanizeKey(types.join(', '))

/** What a learner ticked after a lesson, where the stored key does not read as a sentence. */
const FEEDBACK_TAGS: Record<string, string> = {
  pacing_too_fast: 'Too fast',
  length_would_churn: 'The length would make them stop',
  length_would_not_churn: 'The length is fine for them',
}

export const feedbackTag = (tag: string) => FEEDBACK_TAGS[tag] ?? humanizeKey(tag)

/** Shown once per page that uses the words. */
export const PROGRESS_MEANING =
  'Started means the learner finished at least one lesson of the module. Average progress is how much of it those learners have finished.'
