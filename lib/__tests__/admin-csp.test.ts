import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * SEC-5: what the browser may load and contact from an admin page. Scripts keep
 * 'unsafe-inline' (no nonces), so the rest is what limits an injected script: nowhere to send
 * data, no foreign frame, form target, plugin or base address.
 */
async function policy(nodeEnv: 'production' | 'development'): Promise<Record<string, string[]>> {
  vi.resetModules()
  vi.stubEnv('NODE_ENV', nodeEnv)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.example')
  const { default: config } = await import('../../next.config')
  const [rule] = (await config.headers?.()) ?? []
  const value = rule.headers.find((header) => header.key === 'Content-Security-Policy')?.value ?? ''
  return Object.fromEntries(
    value
      .split(';')
      .map((directive) => directive.trim().split(' '))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name, sources])
  )
}

afterEach(() => vi.unstubAllEnvs())

describe('Content-Security-Policy', () => {
  it('lets a production page contact and load code from this site only', async () => {
    const csp = await policy('production')
    expect(csp['connect-src']).toEqual(["'self'"])
    expect(csp['script-src']).toEqual(["'self'", "'unsafe-inline'"])
    expect(csp['style-src']).toEqual(["'self'", "'unsafe-inline'"])
    expect(csp['font-src']).toEqual(["'self'", 'data:'])
  })

  it('blocks plugins, base address changes, foreign form targets and framing', async () => {
    const csp = await policy('production')
    expect(csp['object-src']).toEqual(["'none'"])
    expect(csp['base-uri']).toEqual(["'none'"])
    expect(csp['form-action']).toEqual(["'self'"])
    expect(csp['frame-ancestors']).toEqual(["'none'"])
    expect(csp['frame-src']).toEqual(["'self'"])
  })

  it('still shows avatars, uploads and email images from any https address', async () => {
    expect((await policy('production'))['img-src']).toEqual(["'self'", 'data:', 'blob:', 'https:'])
  })

  it('allows hot reload in development only', async () => {
    const csp = await policy('development')
    expect(csp['script-src']).toContain("'unsafe-eval'")
    expect(csp['connect-src']).toContain('ws:')
  })
})
