import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import AdminLoginPage from '@/app/admin/login/page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

/**
 * A form without a method is sent as GET when it is submitted before React has loaded, which
 * puts the password in the address bar, the browser history and the server logs.
 */
describe('the login form before React has loaded', () => {
  const html = renderToString(<AdminLoginPage />)

  it('can never put the password in the URL', () => {
    expect(html).toMatch(/<form[^>]*method="post"/)
  })

  it('cannot be submitted yet', () => {
    const submit = html.match(/<button[^>]*type="submit"[^>]*>/)?.[0]
    expect(submit).toMatch(/\sdisabled/)
  })
})
