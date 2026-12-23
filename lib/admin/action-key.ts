import { createHash } from 'node:crypto'

const REPEAT_WINDOW_MS = 10 * 60 * 1000

/** How many earlier rows with one prefix are worth looking at. */
export const EARLIER_ROWS = 20

/** The start of the key of everything with this content, whoever asked for it. */
export function actionPrefix(name: string, content: unknown): string {
  return `${name}-${createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 32)}-`
}

/** True for a row so new that the same request again is a double click or a retry, not a wish for a second one. */
export const isRepeat = (createdAt: string): boolean => Date.now() - Date.parse(createdAt) < REPEAT_WINDOW_MS

/**
 * The key for the next row, given the newest one with the same prefix. Two requests at the same
 * moment see the same newest row, so they get the same key and the unique index stops one.
 */
export const nextActionKey = (prefix: string, newest: { id: string } | undefined): string => `${prefix}${newest?.id ?? 'first'}`
