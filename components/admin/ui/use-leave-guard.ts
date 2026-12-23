'use client'

import * as React from 'react'

/** The page a plain left click on a link goes to, or null when it does not leave this page. */
function linkedPage(event: MouseEvent): string | null {
  const isPlainClick = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  const link = isPlainClick && event.target instanceof Element ? event.target.closest('a') : null
  if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null
  const url = new URL(link.href, window.location.href)
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return null
  return url.pathname + url.search + url.hash
}

/** The part of the browser's Navigation API used here. TypeScript does not know it yet. */
interface TraverseEvent extends Event {
  navigationType: string
  destination: { url: string }
}

/** The page browser Back or Forward goes to, or null when it does not leave this page. */
function traversedPage(event: TraverseEvent): string | null {
  if (event.navigationType !== 'traverse' || !event.cancelable) return null
  const url = new URL(event.destination.url)
  if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return null
  return url.pathname + url.search + url.hash
}

/**
 * Asks before unsaved edits are lost: the browser's own question when the tab closes or
 * reloads, and `leavingTo` for a click on a link inside the console or browser Back. A browser
 * without the Navigation API goes back without the question.
 */
export function useLeaveGuard(hasUnsavedEdits: boolean) {
  const [leavingTo, setLeavingTo] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!hasUnsavedEdits) return
    const handleUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    const stop = (event: Event, page: string | null) => {
      if (!page) return
      event.preventDefault()
      event.stopPropagation()
      setLeavingTo(page)
    }
    const handleClick = (event: MouseEvent) => stop(event, linkedPage(event))
    const handleTraverse = (event: Event) => stop(event, traversedPage(event as TraverseEvent))
    const { navigation } = window as { navigation?: EventTarget }
    window.addEventListener('beforeunload', handleUnload)
    document.addEventListener('click', handleClick, { capture: true })
    navigation?.addEventListener('navigate', handleTraverse)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      document.removeEventListener('click', handleClick, { capture: true })
      navigation?.removeEventListener('navigate', handleTraverse)
    }
  }, [hasUnsavedEdits])

  return { leavingTo, stay: () => setLeavingTo(null) }
}
