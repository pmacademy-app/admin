import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let mounted: { root: Root; container: HTMLElement } | null = null

/** Renders into the page. Call again to update the same tree, and `cleanup` after each test. */
export async function render(node: React.ReactNode): Promise<HTMLElement> {
  if (!mounted) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    mounted = { root: createRoot(container), container }
  }
  const { root, container } = mounted
  await act(async () => root.render(node))
  return container
}

export async function cleanup() {
  if (!mounted) return
  const { root, container } = mounted
  mounted = null
  await act(async () => root.unmount())
  container.remove()
}

/** Dialogs open outside the container, so queries look at the whole page. */
export const all = <E extends HTMLElement = HTMLElement>(selector: string) =>
  Array.from(document.querySelectorAll<E>(selector))

export function one<E extends HTMLElement = HTMLElement>(selector: string): E {
  const found = document.querySelector<E>(selector)
  if (!found) throw new Error(`Nothing matches ${selector}`)
  return found
}

export function button(name: string): HTMLButtonElement {
  const found = all<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() === name
  )
  if (!found) throw new Error(`No button called "${name}"`)
  return found
}

/** Cannot be used now. A button that keeps the focus says so without the `disabled` attribute. */
export const isOff = (el: HTMLButtonElement) => el.disabled || el.getAttribute('aria-disabled') === 'true'

export const click = (el: HTMLElement) => act(async () => el.click())

/** Dispatches the key on `el`. Resolves to false when something called preventDefault. */
export async function press(el: Element, key: string, init: KeyboardEventInit = {}): Promise<boolean> {
  let notPrevented = true
  await act(async () => {
    notPrevented = el.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    )
  })
  return notPrevented
}

export async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set
  await act(async () => {
    setValue?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Lets timers and promises that are due run. */
export const wait = (ms = 0) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))

/** A promise the test settles when it wants to. */
export function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}
