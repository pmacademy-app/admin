import * as React from 'react'

export interface RemoteSearch<T> {
  /** `loading` starts with the first keystroke, so the pause before sending does not read as "nothing found". */
  status: 'idle' | 'loading' | 'failed' | 'done'
  /** The newest answer. While loading this is still the one for the previous query. */
  data: T | null
  retry: () => void
}

/**
 * Searches as someone types. Waits for a pause, cancels the request a newer query replaces and
 * ignores its answer, so a slow reply to "a" never ends up under "anna".
 */
export function useRemoteSearch<T>(
  query: string,
  /** Resolves to `null` when the search failed. */
  load: (query: string, signal: AbortSignal) => Promise<T | null>,
  { minLength = 1, delayMs = 250 }: { minLength?: number; delayMs?: number } = {}
): RemoteSearch<T> {
  const wanted = query.trim()
  const enabled = wanted.length >= minLength
  const [answer, setAnswer] = React.useState<{ query: string; data: T | null } | null>(null)
  const [attempt, setAttempt] = React.useState(0)
  const runLoad = React.useEffectEvent(load)

  React.useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const data = await runLoad(wanted, controller.signal).catch(() => null)
      if (!controller.signal.aborted) setAnswer({ query: wanted, data })
    }, delayMs)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [wanted, enabled, delayMs, attempt])

  const retry = () => {
    setAnswer(null)
    setAttempt((count) => count + 1)
  }

  if (!enabled) return { status: 'idle', data: null, retry }
  if (answer?.query !== wanted) return { status: 'loading', data: answer?.data ?? null, retry }
  return { status: answer.data === null ? 'failed' : 'done', data: answer.data, retry }
}
