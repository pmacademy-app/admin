/**
 * Giving admin access needs the acting admin's password (PATCH /api/admin/users answers
 * STEP_UP_REQUIRED without it). Taking it away does not.
 *
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render, type } from './helpers/dom'

const refresh = vi.fn()
const toast = vi.fn()
const apiPatch = vi.fn()

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/lib/api/client', () => ({ apiPatch: (...args: unknown[]) => apiPatch(...args) }))

import { UserRoleToggle } from '@/components/admin/users/UserRoleToggle'

beforeEach(() => {
  vi.clearAllMocks()
  apiPatch.mockResolvedValue({ ok: true, data: { success: true } })
})
afterEach(cleanup)

const confirmButton = () => one<HTMLButtonElement>('button[type="submit"]')

describe('UserRoleToggle', () => {
  it('asks for the password before giving admin access, and sends it', async () => {
    await render(<UserRoleToggle userId="u1" isAdmin={false} email="ada@example.test" />)
    await click(button('Make admin'))

    const password = one<HTMLInputElement>('input[type="password"]')
    expect(password.autocomplete).toBe('current-password')
    expect(confirmButton().disabled).toBe(true)

    await type(password, 'typed-by-hand')
    await click(confirmButton())

    expect(apiPatch).toHaveBeenCalledWith('/api/admin/users', {
      targetUserId: 'u1',
      makeAdmin: true,
      currentPassword: 'typed-by-hand',
    })
    expect(toast).toHaveBeenCalledWith('ada@example.test is now an admin', 'success')
    expect(refresh).toHaveBeenCalled()
  })

  it('takes admin access away without a password', async () => {
    await render(<UserRoleToggle userId="u1" isAdmin email="ada@example.test" />)
    await click(button('Remove admin access'))
    expect(all('input')).toHaveLength(0)

    await click(confirmButton())
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/users', { targetUserId: 'u1', makeAdmin: false })
  })

  it('stays open with the reason when the server refuses, and reports no success', async () => {
    apiPatch.mockResolvedValue({ ok: false, error: { message: 'Your current password is incorrect.' } })
    await render(<UserRoleToggle userId="u1" isAdmin={false} email="ada@example.test" />)
    await click(button('Make admin'))
    await type(one<HTMLInputElement>('input[type="password"]'), 'wrong')
    await click(confirmButton())

    expect(one('[role="alertdialog"] [role="alert"]').textContent).toContain('Your current password is incorrect.')
    expect(toast).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('forgets the password when the dialog is closed', async () => {
    await render(<UserRoleToggle userId="u1" isAdmin={false} email="ada@example.test" />)
    await click(button('Make admin'))
    await type(one<HTMLInputElement>('input[type="password"]'), 'typed-by-hand')
    await click(button('Cancel'))
    await click(button('Make admin'))
    expect(one<HTMLInputElement>('input[type="password"]').value).toBe('')
  })
})
