import type { ApiError, ApiResult } from '@/lib/api/client'

/** A broadcast or a note as the server has it now. */
export interface SavedMessage {
  status: string
}

/** What is known after a send or a schedule. Only `refused` proves that it reached nobody. */
export type SendAttempt<Data, Item> =
  | { kind: 'done'; data: Data }
  | { kind: 'refused'; error: ApiError }
  /** The answer said nothing certain, but the server still has the message as it was before. */
  | { kind: 'waiting'; item: Item; cause?: ApiError }
  /** The message is on its way or over, whatever the answer said. */
  | { kind: 'moved'; item: Item }
  /** The message could not be read either. */
  | { kind: 'unsure'; error: ApiError; checkAgain: () => Promise<SendAttempt<never, Item>> }

interface LookUp<Item> {
  /** Reads the message again. */
  read: () => Promise<ApiResult<Item>>
  /** True while nothing has happened to it. */
  isWaiting: (item: Item) => boolean
}

/** Finds out where a message stands. */
export async function lookUp<Item>(
  { read, isWaiting }: LookUp<Item>,
  cause?: ApiError
): Promise<SendAttempt<never, Item>> {
  const current = await read()
  if (!current.ok) {
    return { kind: 'unsure', error: current.error, checkAgain: () => lookUp({ read, isWaiting }, cause) }
  }
  return isWaiting(current.data) ? { kind: 'waiting', item: current.data, cause } : { kind: 'moved', item: current.data }
}

/** A send writes to its own message, so for the server a running one was "changed" too. */
const isMessageChanged = ({ code, extra }: ApiError) =>
  code === 'CONTENT_CHANGED' && !('templateUpdatedAt' in (extra ?? {}))

/** The server said no before it started. After every other error it may have sent something. */
const isRefusal = ({ kind, status, code }: ApiError) =>
  kind === 'http' && status >= 400 && status < 500 && code !== 'INVALID_STATUS'

/**
 * Sends or schedules a saved message. The server works through hundreds of people before it
 * answers, so when that answer gets lost the message is looked up instead of guessed about.
 */
export async function attemptSend<Data, Item>(
  send: () => Promise<ApiResult<Data>>,
  message: LookUp<Item>
): Promise<SendAttempt<Data, Item>> {
  const result = await send()
  if (result.ok) return { kind: 'done', data: result.data }

  const { error } = result
  if (isRefusal(error) && !isMessageChanged(error)) return { kind: 'refused', error }
  const found = await lookUp(message, error)
  return found.kind === 'waiting' && isMessageChanged(error) ? { kind: 'refused', error } : found
}
