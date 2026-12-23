'use client'

import * as React from 'react'

/**
 * For a form whose button stays in view while its fields scroll: an error that is off screen looks
 * like a button that does nothing. Call `showProblem` when the error is set. The first field that
 * is wrong gets the keyboard and comes on screen, or the message when it is not about a field.
 */
export function useShowProblem() {
  const formRef = React.useRef<HTMLDivElement>(null)
  const [problems, setProblems] = React.useState(0)

  React.useEffect(() => {
    if (problems === 0) return
    const field = formRef.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')
    field?.focus({ preventScroll: true })
    // Not only the control: its label is above it, and what is wrong with it below.
    const shown = field?.labels?.[0]?.parentElement ?? field ?? formRef.current?.querySelector('[role="alert"]')
    shown?.scrollIntoView?.({ block: 'center' })
  }, [problems])

  return { formRef, showProblem: () => setProblems((count) => count + 1) }
}
