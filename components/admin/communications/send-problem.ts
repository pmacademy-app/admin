import type { ApiError } from '@/lib/api/client'
import { pluralize } from '@/lib/admin/format'

/** Why a send, a schedule or a save was refused, and what the person can do about it. */
export interface SendProblem {
  message: string
  /** The audience is a different size now. Ask again with this number. */
  currentCount?: number
  /** It has been waiting or half sent for more than 48 hours. Going on needs a second yes. */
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
  const { currentCount, missingVariables, resetInMs } = error.extra ?? {}

  switch (error.code) {
    case 'AUDIENCE_CHANGED':
      if (typeof currentCount !== 'number') break
      return { message: describeAudienceChange(currentCount, expectedCount), currentCount }
    case 'AUDIENCE_EMPTY':
      return { message: error.message, currentCount: 0 }
    case 'STALE_BROADCAST':
      // Only the server knows whether it ever started.
      return { message: error.message, isStale: true }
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

export type MessageNoun = 'email' | 'note'
export type SendAction = 'send' | 'schedule'

const STILL: Record<string, string> = { scheduled: 'still scheduled', paused: 'still paused' }

/** The answer said nothing certain, and the server was asked again: nothing has happened yet. */
export function describeWaiting(noun: MessageNoun, status: string, cause?: ApiError): string {
  let reason = 'The server did not answer.'
  if (cause?.code === 'INVALID_STATUS') reason = 'That did not work just now.'
  else if (cause?.kind === 'http') reason = cause.message
  return `${reason} The ${noun} is ${STILL[status] ?? 'still a draft'}. Press the button to try again: nobody gets it twice.`
}

const outcomeOf = (noun: MessageNoun, action: SendAction) =>
  `whether the ${noun} ${action === 'send' ? 'went out' : 'is scheduled'}`

/** Neither the send nor the look-up after it got an answer. */
export const describeUnsure = (noun: MessageNoun, action: SendAction) =>
  `The server does not answer, so it is not known ${outcomeOf(noun, action)}. Check again, or reload the page and look in the list.`

/** The same for someone who leaves without checking. */
export const describeLeftUnsure = (noun: MessageNoun, action: SendAction) =>
  `It is not known ${outcomeOf(noun, action)}. Reload the page and look in the list before you do anything else with it.`
