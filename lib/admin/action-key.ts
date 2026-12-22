import { createHash } from 'node:crypto'

const WINDOW_MS = 10 * 60 * 1000

/**
 * The same key for the same action within ten minutes, so a double click or a retry after a
 * timeout is recognised instead of being sent twice. A caller with its own key should use that.
 */
export function actionKey(prefix: string, action: unknown, now = Date.now()): string {
  const hash = createHash('sha256').update(JSON.stringify(action)).digest('hex').slice(0, 32)
  return `${prefix}-${hash}-${Math.floor(now / WINDOW_MS)}`
}
