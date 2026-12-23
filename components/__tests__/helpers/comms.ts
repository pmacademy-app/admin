import { act } from 'react'
import { all } from './dom'

/** Answers of the typed API client, for tests of the Communications screens. */
export const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data })

export const refused = (code: string, message: string, extra?: Record<string, unknown>) => ({
  ok: false as const,
  error: { kind: 'http' as const, code, message, status: 409, extra },
})

/** What the client answers when the request, or the answer to it, never arrived. */
export const lost = {
  ok: false as const,
  error: {
    kind: 'network' as const,
    code: 'NETWORK_ERROR',
    message: 'Could not reach the server. Check your connection and try again.',
    status: 0,
  },
}

/** `type` for a textarea. */
export async function write(area: HTMLTextAreaElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    setValue?.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

export async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

/** The control that belongs to a visible label. */
export function field<E extends HTMLElement = HTMLInputElement>(label: string): E {
  const found = all<HTMLLabelElement>('label').find((el) => (el.textContent ?? '').replace('*', '').trim() === label)
  const control = found?.htmlFor && document.getElementById(found.htmlFor)
  if (!control) throw new Error(`No field called "${label}"`)
  return control as unknown as E
}

/** The radio card with this label. */
export function radio(label: string): HTMLInputElement {
  const found = all<HTMLInputElement>('input[type=radio]').find((el) =>
    (el.closest('label')?.textContent ?? '').startsWith(label)
  )
  if (!found) throw new Error(`No choice called "${label}"`)
  return found
}

export const hasButton = (name: string) =>
  all('button').some((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() === name)

export const pageText = () => (document.body.textContent ?? '').replace(/\s+/g, ' ')

/** The row of a table that contains this text. */
export function rowOf(text: string): HTMLElement {
  const found = all('tbody tr').find((el) => el.textContent?.includes(text))
  if (!found) throw new Error(`No row with "${text}"`)
  return found
}

export function buttonIn(parent: HTMLElement, name: string): HTMLButtonElement {
  const found = [...parent.querySelectorAll('button')].find((el) => el.textContent?.trim() === name)
  if (!found) throw new Error(`No button called "${name}" in that row`)
  return found
}
