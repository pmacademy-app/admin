/** The owner's own words for the ten weekly emails. The learner site reads them at every send. */
import { z } from 'zod'
import { RouteError } from '@/lib/api/with-route'
import {
  unknownWeeklyTokens,
  WEEKLY_EMAIL_TEXT,
  WEEKLY_TEXT_FIELDS,
  WEEKLY_TEXT_SETTING,
  type WeeklyText,
} from '@/lib/growth/weekly-email-text'
import type { WeeklyEmailKey } from '@/lib/growth/weekly-emails'
import type { RecordAudit } from './comms-route'
import { readSettingsRow, writeSettingsRow } from './settings-row'

const words = (what: string, max: number) =>
  z.string().trim().min(1, `Write the ${what}.`).max(max, `Keep the ${what} under ${max} characters.`)

export const weeklyTextSchema = z.object({
  subject: words('subject', 200),
  preview: words('inbox preview', 200),
  heading: words('heading', 200),
  body: words('text', 3000),
  button: words('button label', 60),
})

const originalText = (key: WeeklyEmailKey) => weeklyTextSchema.parse(WEEKLY_EMAIL_TEXT[key])
const isSame = (a: WeeklyText, b: WeeklyText) => WEEKLY_TEXT_FIELDS.every((field) => a[field] === b[field])

async function readTexts() {
  const { value, updatedAt } = await readSettingsRow(WEEKLY_TEXT_SETTING)
  const texts = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  return { texts, updatedAt, textOf: (key: WeeklyEmailKey) => weeklyTextSchema.safeParse(texts[key]).data ?? originalText(key) }
}

/** Looks up the text learners get: the changed one, or the original. */
export const loadWeeklyTexts = async () => (await readTexts()).textOf

const changedMeanwhile = () =>
  new RouteError(
    409,
    'CONTENT_CHANGED',
    'Someone else changed this email after you opened it. Your text is still here, but it is not saved.'
  )

/** Saves over `expected`, the text the editor was opened with. The original text is stored as no change. */
export async function saveWeeklyText(
  key: WeeklyEmailKey,
  text: WeeklyText,
  expected: WeeklyText,
  recordAudit: RecordAudit
): Promise<{ message: string }> {
  const unknown = unknownWeeklyTokens(key, text)
  if (unknown.length > 0) {
    throw new RouteError(400, 'VALIDATION', `This email cannot fill in ${unknown.map((name) => `{{${name}}}`).join(', ')}.`)
  }
  const { texts, updatedAt, textOf } = await readTexts()
  const current = textOf(key)
  if (!isSame(current, expected)) throw changedMeanwhile()

  const isOriginal = isSame(text, originalText(key))
  await recordAudit({ templateKey: key, before: current, after: text })
  const next = { ...texts }
  if (isOriginal) delete next[key]
  else next[key] = text
  // Another weekly email saved at the same moment also changes this row.
  if (!(await writeSettingsRow(WEEKLY_TEXT_SETTING, next, updatedAt))) {
    throw changedMeanwhile()
  }
  return { message: isOriginal ? 'Saved. Learners get the original text again.' : 'Saved. Learners get this text from now on.' }
}
