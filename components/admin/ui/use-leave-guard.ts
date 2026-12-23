'use client'

import * as React from 'react'

/** The page behind an address of this console, or null when going there keeps the form on screen. */
function pageWithoutForm(address: string, formParam: string | undefined): string | null {
  const here = new URL(window.location.href)
  const url = new URL(address, here)
  if (url.origin !== here.origin) return null
  const isSameForm = !formParam || url.searchParams.get(formParam) === here.searchParams.get(formParam)
  if (url.pathname === here.pathname && isSameForm) return null
  return url.pathname + url.search + url.hash
}

/** The address a plain left click on a link opens in this window. */
function linkedAddress(event: MouseEvent): string | null {
  const isPlainClick = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  const link = isPlainClick && event.target instanceof Element ? event.target.closest('a') : null
  if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null
  return link.href
}

/** The part of the browser's Navigation API used here. TypeScript does not know it yet. */
interface TraverseEvent extends Event {
  navigationType: string
  destination: { url: string }
}

/** The address browser Back or Forward opens, when the browser lets this page stop it. */
const traversedAddress = ({ navigationType, cancelable, destination }: TraverseEvent): string | null =>
  navigationType === 'traverse' && cancelable ? destination.url : null

/**
 * Asks before unsaved edits are lost: the browser's own question when the tab closes or
 * reloads, and `leavingTo` for a click on a link inside the console or browser Back. A browser
 * without the Navigation API goes back without the question.
 *
 * A filter, a page number or an anchor of the same page keeps the form, so those do not ask.
 */
export function useLeaveGuard(
  hasUnsavedEdits: boolean,
  /**
   * The parameter in the address that swaps the form for something else, such as `tab`. Leave it
   * out when the page keeps the edits whatever the address says.
   */
  formParam?: string
) {
  const [leavingTo, setLeavingTo] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!hasUnsavedEdits) return
    const handleUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    const stop = (event: Event, address: string | null) => {
      const page = address && pageWithoutForm(address, formParam)
      if (!page) return
      event.preventDefault()
      event.stopPropagation()
      setLeavingTo(page)
    }
    const handleClick = (event: MouseEvent) => stop(event, linkedAddress(event))
    const handleTraverse = (event: Event) => stop(event, traversedAddress(event as TraverseEvent))
    const { navigation } = window as { navigation?: EventTarget }
    window.addEventListener('beforeunload', handleUnload)
    document.addEventListener('click', handleClick, { capture: true })
    navigation?.addEventListener('navigate', handleTraverse)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      document.removeEventListener('click', handleClick, { capture: true })
      navigation?.removeEventListener('navigate', handleTraverse)
    }
  }, [hasUnsavedEdits, formParam])

  return { leavingTo, stay: () => setLeavingTo(null) }
}
