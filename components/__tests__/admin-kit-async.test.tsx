/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as React from 'react'
import { act } from 'react'
import { all, button, cleanup, click, isOff, one, press, render, type, wait } from './helpers/dom'

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }))
const apiGet = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock('@/lib/api/client', () => ({ apiGet }))

import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminRangeSelector } from '@/components/admin/ui/AdminRangeSelector'
import { AdminUserMultiSelectPicker, type SelectedUser } from '@/components/admin/ui/AdminUserMultiSelectPicker'

beforeEach(() => {
  vi.resetAllMocks()
  nav.search = ''
})
afterEach(cleanup)

describe('AdminButton', () => {
  it('keeps the keyboard when it goes off after a press, and does nothing then', async () => {
    const save = vi.fn()
    const show = (isSaved: boolean) => render(<AdminButton keepsFocus disabled={isSaved} onClick={save}>Save</AdminButton>)
    await show(false)
    button('Save').focus()
    await click(button('Save'))
    await show(true)
    expect(document.activeElement).toBe(button('Save'))
    // A browser takes the keyboard from a button with this attribute. The test one does not.
    expect(button('Save').hasAttribute('disabled')).toBe(false)
    expect(isOff(button('Save'))).toBe(true)
    await click(button('Save'))
    expect(save).toHaveBeenCalledTimes(1)
  })
})

describe('AdminUserMultiSelectPicker', () => {
  function Picker() {
    const [users, setUsers] = React.useState<SelectedUser[]>([])
    return <AdminUserMultiSelectPicker selectedUsers={users} onChange={setUsers} aria-label="Learners" />
  }
  const field = () => one<HTMLInputElement>('input')
  const search = async (query: string) => {
    field().focus()
    await type(field(), query)
    await wait(300)
  }

  it('picks a learner from the keyboard and names the button that removes them', async () => {
    apiGet.mockResolvedValue({
      ok: true,
      data: { success: true, users: [{ id: 'u1', fullName: 'Anna Rao', email: 'anna@example.test' }] },
    })
    await render(<Picker />)
    await search('anna')
    await press(field(), 'Enter')
    await click(button('Remove Anna Rao'))
    expect(all('button[aria-label="Remove Anna Rao"]')).toHaveLength(0)
  })

  it('says a failed search failed instead of "no learners"', async () => {
    apiGet.mockResolvedValue({ ok: false })
    await render(<Picker />)
    await search('anna')
    expect(button('Try again')).toBeTruthy()
  })
})

describe('AdminUserMultiSelectPicker beside a button', () => {
  const list = () => all('[role="listbox"]')
  const leaveFor = (next: HTMLElement) =>
    act(async () => one('input').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: next })))
  const openList = async () => {
    apiGet.mockResolvedValue({
      ok: true,
      data: { success: true, users: [{ id: 'u1', fullName: 'Anna Rao', email: 'anna@example.test' }] },
    })
    await render(
      <>
        <AdminUserMultiSelectPicker selectedUsers={[]} onChange={() => {}} aria-label="Learners" />
        <AdminButton>Next</AdminButton>
      </>
    )
    one('input').focus()
    await type(one<HTMLInputElement>('input'), 'anna')
    await wait(300)
    expect(list()).toHaveLength(1)
  }

  it('stays open until a press on the button is over, so the button does not move away from the pointer', async () => {
    await openList()
    await act(async () => button('Next').dispatchEvent(new Event('pointerdown', { bubbles: true })))
    await leaveFor(button('Next'))
    expect(list()).toHaveLength(1)
    await click(button('Next'))
    expect(list()).toHaveLength(0)
  })

  it('closes at once when the keyboard leaves it', async () => {
    await openList()
    await leaveFor(button('Next'))
    expect(list()).toHaveLength(0)
  })

  it('closes when a press ends somewhere else', async () => {
    await openList()
    await act(async () => button('Next').dispatchEvent(new Event('pointerdown', { bubbles: true })))
    await leaveFor(button('Next'))
    await act(async () => document.body.dispatchEvent(new Event('pointerup', { bubbles: true })))
    await wait(400)
    expect(list()).toHaveLength(0)
  })
})

describe('AdminRangeSelector', () => {
  it('asks for nothing until both custom dates are set the right way round', async () => {
    await render(<AdminRangeSelector />)
    await click(button('Custom'))
    expect(nav.push).not.toHaveBeenCalled()
    const [from, to] = all<HTMLInputElement>('input[type="date"]')
    await type(from, '2026-12-10')
    expect(button('Apply').disabled).toBe(true)
    await type(to, '2026-12-01')
    expect(document.body.textContent).toContain('The start date is after the end date.')
    await type(to, '2026-12-20')
    await click(button('Apply'))
    expect(nav.push).toHaveBeenCalledWith('/admin?range=custom&from=2026-12-10&to=2026-12-20', { scroll: false })
  })

  it('does not load a range whose year is still being typed', async () => {
    await render(<AdminRangeSelector />)
    await click(button('Custom'))
    const [from, to] = all<HTMLInputElement>('input[type="date"]')
    await type(from, '0002-12-10')
    await type(to, '2026-12-20')
    await click(button('Apply'))
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('offers no day after today in India', async () => {
    // 1:30 AM on 23 December in India; still 22 December in UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T20:00:00Z') })
    onTestFinished(() => void vi.useRealTimers())
    await render(<AdminRangeSelector />)
    await click(button('Custom'))
    const [from, to] = all<HTMLInputElement>('input[type="date"]')
    expect([from.max, to.max]).toEqual(['2026-12-23', '2026-12-23'])

    await type(from, '2026-12-20')
    await type(to, '2026-12-24')
    await click(button('Apply'))
    expect(nav.push).not.toHaveBeenCalled()
    await type(to, '2026-12-23')
    await click(button('Apply'))
    expect(nav.push).toHaveBeenCalledTimes(1)
  })
})

describe('AdminKpiCard', () => {
  it('says Unavailable for a number that could not be read, and shows a real zero', async () => {
    await render(
      <>
        <AdminKpiCard title="Users" value={null} trend={{ value: '+4%' }} />
        <AdminKpiCard title="Errors" value={0} unavailable="The database did not answer." />
        <AdminKpiCard title="Signups" value={0} />
        <AdminKpiCard title="Lessons" value={1301} />
      </>
    )
    const text = document.body.textContent
    expect(text).toContain('UsersUnavailable')
    expect(text).not.toContain('+4%')
    expect(text).toContain('ErrorsUnavailableThe database did not answer.')
    expect(text).toContain('Signups0')
    expect(text).toContain('Lessons1,301')
  })
})
