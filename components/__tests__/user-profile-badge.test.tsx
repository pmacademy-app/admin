/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render } from './helpers/dom'

const apiPost = vi.fn()
const refresh = vi.fn()
const toast = vi.fn()

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/lib/api/client', () => ({ apiPost: (...args: unknown[]) => apiPost(...args) }))

import { UserPortfolioVerificationToggle } from '@/components/admin/users/UserPortfolioVerificationToggle'

const show = (override: 'verified' | 'rejected' | null) =>
  render(<UserPortfolioVerificationToggle userId="u1" name="Asha" isVerified={false} override={override} />)
const confirm = () => click(all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!)

beforeEach(() => {
  vi.resetAllMocks()
  apiPost.mockResolvedValue({ ok: true, status: 200, data: {} })
})
afterEach(cleanup)

describe('“Profile complete” badge', () => {
  it('sends the setting that was on screen, automatic included', async () => {
    await show(null)
    await click(button('Always show'))
    await confirm()
    expect(apiPost).toHaveBeenCalledWith('/api/admin/users/u1/portfolio-verification', {
      override: 'verified',
      expectedOverride: null,
    })
    expect(toast).toHaveBeenCalledWith('The badge now always shows for Asha', 'success')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('says so and loads the new setting when another admin changed it first', async () => {
    apiPost.mockResolvedValue({ ok: false, error: { status: 409, message: 'Someone else changed this badge.' } })
    await show('rejected')
    await click(button('Always show'))
    await confirm()
    expect(one('[role="alertdialog"]').textContent).toContain('Someone else changed this badge.')
    expect(toast).not.toHaveBeenCalled()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('does not reload after any other failure', async () => {
    apiPost.mockResolvedValue({ ok: false, error: { status: 500, message: 'Try again in a minute.' } })
    await show(null)
    await click(button('Never show'))
    await confirm()
    expect(refresh).not.toHaveBeenCalled()
  })
})
