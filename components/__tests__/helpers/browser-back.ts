import { act } from 'react'

/** jsdom has no Navigation API. Call before the view renders, and the answer after the test. */
export function installNavigation(): () => void {
  Object.defineProperty(window, 'navigation', { value: new EventTarget(), configurable: true })
  return () => void Reflect.deleteProperty(window, 'navigation')
}

/** The browser is about to show another entry of its history. True when the page stopped it. */
export async function traverse(url: string, over: { navigationType?: string; cancelable?: boolean } = {}) {
  const event = Object.assign(new Event('navigate', { cancelable: over.cancelable ?? true }), {
    navigationType: over.navigationType ?? 'traverse',
    destination: { url: new URL(url, window.location.href).href },
  })
  await act(async () => (window as unknown as { navigation: EventTarget }).navigation.dispatchEvent(event))
  return event.defaultPrevented
}

/** A click on a link somewhere in the console, such as a tab or the menu. True when the page stopped it. */
export async function followLink(href: string) {
  const link = document.body.appendChild(document.createElement('a'))
  link.href = href
  let wasStopped = true
  // Only runs when the guard let the click through. Stops jsdom from trying to load the page.
  link.addEventListener('click', (event) => {
    wasStopped = false
    event.preventDefault()
  })
  try {
    await act(async () => link.click())
  } finally {
    link.remove()
  }
  return wasStopped
}
