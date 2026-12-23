/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { AdminInput, AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminToggle } from '@/components/admin/ui/AdminToggle'
import { all, button, cleanup, click, one, press, render, type, wait } from './helpers/dom'

afterEach(cleanup)

const describedBy = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)

describe('AdminField', () => {
  it('ends at its control while there is no error, so a button next to it lines up', async () => {
    const region = () => one('[aria-live]')
    await render(<AdminField label="Day"><AdminInput /></AdminField>)
    expect(region().className).toContain('empty:-mt-1.5')
    expect(region().childNodes).toHaveLength(0)
    await render(<AdminField label="Day" error="Pick a day."><AdminInput /></AdminField>)
    expect(region().textContent).toBe('Pick a day.')
  })

  it('ties the label, hint, error and required mark to the control', async () => {
    await render(
      <AdminField label="Name" hint="Shown to learners." error="Enter a name." required>
        <AdminInput />
      </AdminField>
    )
    const input = one<HTMLInputElement>('input')
    expect(input.labels?.[0].textContent).toContain('Name')
    expect(describedBy(input)).toEqual(['Enter a name.', 'Shown to learners.'])
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-required')).toBe('true')
  })

  it('announces an error that appears later', async () => {
    await render(<AdminField label="Name"><AdminInput /></AdminField>)
    const live = one('[aria-live="polite"]')
    expect(one('input').hasAttribute('aria-invalid')).toBe(false)
    await render(<AdminField label="Name" error="Enter a name."><AdminInput /></AdminField>)
    expect(one('[aria-live="polite"]')).toBe(live)
    expect(live.textContent).toBe('Enter a name.')
  })

  it('wires a select, a toggle and a control of your own', async () => {
    await render(
      <>
        <AdminField label="Audience"><AdminSelect><option>Everyone</option></AdminSelect></AdminField>
        <AdminField label="Maintenance mode"><AdminToggle pressed={false} /></AdminField>
        <AdminField label="Date">{(control) => <input type="date" {...control} />}</AdminField>
      </>
    )
    expect(all<HTMLSelectElement>('select, button, input').map((el) => el.labels?.[0].textContent)).toEqual([
      'Audience',
      'Maintenance mode',
      'Date',
    ])
  })
})

describe('AdminToggle', () => {
  it('reports one change per press, from the switch or its label', async () => {
    const onPressedChange = vi.fn()
    await render(
      <>
        <label htmlFor="maintenance">Maintenance mode</label>
        <AdminToggle id="maintenance" pressed={false} onPressedChange={onPressedChange} />
      </>
    )
    await click(one('[role="switch"]'))
    expect(onPressedChange.mock.calls).toEqual([[true]])
    await click(one('label'))
    expect(onPressedChange.mock.calls).toEqual([[true], [true]])
  })

  it('shows what the page says, not what was pressed', async () => {
    await render(<AdminToggle aria-label="Signups" pressed={false} />)
    await click(one('[role="switch"]'))
    expect(one('[role="switch"]').getAttribute('aria-checked')).toBe('false')
  })

  it('ignores presses while a change is being saved, and keeps focus', async () => {
    const onPressedChange = vi.fn()
    await render(<AdminToggle aria-label="Signups" pressed busy onPressedChange={onPressedChange} />)
    one('[role="switch"]').focus()
    await click(one('[role="switch"]'))
    expect(onPressedChange).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(one('[role="switch"]'))
  })
})

describe('AdminSearchInput', () => {
  const input = () => one<HTMLInputElement>('input')

  it('keeps what is being typed when the answer to an earlier query arrives', async () => {
    const onValueChange = vi.fn()
    const field = (value: string) => (
      <AdminSearchInput value={value} onValueChange={onValueChange} debounceMs={5} aria-label="Search users" />
    )
    await render(field(''))
    await type(input(), 'an')
    await wait(20)
    await type(input(), 'anna')
    await render(field('an'))
    expect(input().value).toBe('anna')
    await wait(20)
    expect(onValueChange.mock.calls).toEqual([['an'], ['anna']])
  })

  it('follows a change made elsewhere, such as Clear filters', async () => {
    await render(<AdminSearchInput value="anna" onValueChange={vi.fn()} />)
    await render(<AdminSearchInput value="" onValueChange={vi.fn()} />)
    expect(input().value).toBe('')
  })

  it('sends at once on Enter and on clear', async () => {
    const onValueChange = vi.fn()
    await render(<AdminSearchInput value="" onValueChange={onValueChange} debounceMs={60_000} />)
    await type(input(), 'anna')
    await press(input(), 'Enter')
    expect(onValueChange).toHaveBeenLastCalledWith('anna')
    await click(button('Clear search'))
    expect(onValueChange).toHaveBeenLastCalledWith('')
    expect(document.activeElement).toBe(input())
  })
})
