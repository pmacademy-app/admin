import type { ApiError } from '@/lib/api/client'
import { formatDateTime, pluralize } from '@/lib/admin/format'

/** Why a send, a schedule or a save was refused, and what the person can do about it. */
export interface SendProblem {
  message: string
  /** The audience is a different size now. Ask again with this number. */
  currentCount?: number
  /** The send started long ago. Going on needs a second yes. */
  isStale?: true
  /** The message or its template was edited since it was opened. It has to be read again first. */
  isContentChanged?: true
}

export const people = (count: number) => pluralize(count, 'person', 'people')

function describeWait(resetInMs: unknown): string {
  const seconds = typeof resetInMs === 'number' ? Math.max(1, Math.ceil(resetInMs / 1000)) : 60
  return `Too many sends in a short time. Nothing was sent. Try again in ${pluralize(seconds, 'second')}.`
}

function describeAudienceChange(currentCount: number, expectedCount: number): string {
  const was = `The audience changed from ${people(expectedCount)} to ${people(currentCount)}.`
  return `${was} Nothing was sent. Check the new number and confirm again.`
}

/**
 * Turns a refused request into a next step. The server's own messages are written for the
 * admin, so only the ones that need a number or a date of this screen are rewritten.
 */
export function describeSendProblem(error: ApiError, expectedCount: number): SendProblem {
  const { currentCount, missingVariables, startedAt, resetInMs } = error.extra ?? {}

  switch (error.code) {
    case 'AUDIENCE_CHANGED':
      if (typeof currentCount !== 'number') break
      return { message: describeAudienceChange(currentCount, expectedCount), currentCount }
    case 'AUDIENCE_EMPTY':
      return { message: error.message, currentCount: 0 }
    case 'STALE_BROADCAST': {
      const since = typeof startedAt === 'string' ? ` on ${formatDateTime(startedAt)}` : ' more than 48 hours ago'
      return {
        message: `This send started${since} and did not finish. Press the button again if you still want to send it.`,
        isStale: true,
      }
    }
    case 'CONTENT_CHANGED':
      return {
        message: `${'templateUpdatedAt' in (error.extra ?? {}) ? 'The template' : 'It'} was edited after you opened this. Nothing was sent. Read it again, then send it.`,
        isContentChanged: true,
      }
    case 'TEMPLATE_NOT_SENDABLE':
      return { message: `${error.message} Nothing was sent. Pick another template.` }
    case 'MISSING_VARIABLES': {
      const names = Array.isArray(missingVariables) ? missingVariables.join(', ') : ''
      return {
        message: `This template needs values that differ for each person, and a broadcast cannot fill them in${names && `: ${names}`}. Nothing was sent. Pick another template.`,
      }
    }
    case 'RATE_LIMITED':
      return { message: describeWait(resetInMs) }
  }
  return { message: error.message }
}
