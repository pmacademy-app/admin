/**
 * @vitest-environment jsdom
 */
import * as React from 'react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminDateFilter } from '@/components/admin/ui/AdminDateFilter'
import { AdminField } from '@/components/admin/ui/AdminField'
import { cleanup, one, render, type } from './helpers/dom'

const apply = vi.fn()
const input = () => one<HTMLInputElement>('input[type="date"]')
const show = (value: string) =>
  render(
    <AdminField label="From">
      <AdminDateFilter value={value} onValueChange={apply} />
    </AdminField>
  )
const leave = () => act(async () => input().dispatchEvent(new FocusEvent('focusout', { bubbles: true })))

/** What Chrome reports while a part of the date is still empty: no value, and bad input. */
async function emptyOnePart() {
  Object.defineProperty(input(), 'validity', { configurable: true, value: { badInput: true } })
  await type(input(), '')
}

afterEach(async () => {
  await cleanup()
  apply.mockClear()
})

describe('AdminDateFilter', () => {
  it('waits for the whole year', async () => {
    await show('')
    for (const typed of ['0002-01-12', '0020-01-12', '0202-01-12']) {
      await type(input(), typed)
      expect(input().value).toBe(typed)
    }
    expect(apply).not.toHaveBeenCalled()

    await type(input(), '2026-01-12')
    expect(apply).toHaveBeenCalledExactlyOnceWith('2026-01-12')
  })

  it('does not apply a year with a digit too many', async () => {
    await show('')
    await type(input(), '20261-01-12')
    expect(apply).not.toHaveBeenCalled()
  })

  it('keeps the filter while a part of the date is empty, and shows it again when the field is left', async () => {
    await show('2026-12-14')
    await emptyOnePart()
    expect(apply).not.toHaveBeenCalled()
    await leave()
    expect(input().value).toBe('2026-12-14')
  })

  it('removes the filter when the field is cleared', async () => {
    await show('2026-12-14')
    await type(input(), '')
    expect(apply).toHaveBeenCalledExactlyOnceWith('')
  })

  it('removes the filter when the parts are emptied one by one', async () => {
    await show('2026-12-14')
    await emptyOnePart()
    // Emptying the last part changes no value, so the browser reports nothing until the field is left.
    Object.defineProperty(input(), 'validity', { configurable: true, value: { badInput: false } })
    await leave()
    expect(apply).toHaveBeenCalledExactlyOnceWith('')
    expect(input().value).toBe('')
  })

  it('reports nothing when an empty field is left', async () => {
    await show('')
    await leave()
    expect(apply).not.toHaveBeenCalled()
  })

  it('follows a change made elsewhere', async () => {
    await show('2026-12-14')
    await show('')
    expect(input().value).toBe('')
  })

  it('does not let a slow answer overwrite newer typing', async () => {
    await show('')
    await type(input(), '2026-12-01')
    await type(input(), '0002-12-01')
    await show('2026-12-01')
    expect(input().value).toBe('0002-12-01')
  })
})
