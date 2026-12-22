import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADMIN_NAV, getAdminBreadcrumb } from '@/lib/admin/navigation'

const CONSOLE = path.resolve(process.cwd(), 'app/admin/(console)')

/** Every address with a page of its own; old addresses that only redirect are left out. */
function pageRoutes(dir = CONSOLE, route = '/admin'): string[] {
  const page = path.join(dir, 'page.tsx')
  const own = existsSync(page) && !/\bredirect\(/.test(readFileSync(page, 'utf8')) ? [route] : []
  const below = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => pageRoutes(path.join(dir, entry.name), `${route}/${entry.name}`))
  return [...own, ...below]
}

describe('admin pages', () => {
  it('finds the pages', () => {
    expect(pageRoutes()).toContain('/admin/analytics/funnel')
  })

  it.each(pageRoutes())('%s has a title of its own in the navigation', (route) => {
    const { title, parent } = getAdminBreadcrumb(route.replace(/\[\w+\]/g, 'some-id'))
    expect(title).not.toBe('Admin')
    expect(parent?.name).not.toBe(title)
  })

  it.each(pageRoutes())('%s shows its own outline while it loads', (route) => {
    expect(existsSync(path.join(CONSOLE, route.replace('/admin', ''), 'loading.tsx'))).toBe(true)
  })

  it('has one entry for each page, so one entry is the current one', () => {
    const pages = ADMIN_NAV.flatMap((group) => group.items.map((item) => item.href.split('?')[0]))
    expect(new Set(pages).size).toBe(pages.length)
  })

  it('does not say the same thing twice', () => {
    expect(getAdminBreadcrumb('/admin')).toEqual({ title: 'Dashboard', parent: undefined })
    expect(getAdminBreadcrumb('/admin/system')).toEqual({ title: 'System', parent: undefined })
    expect(getAdminBreadcrumb('/admin/security')).toEqual({ title: 'Security', parent: { name: 'System' } })
  })

  it('names pages below a section after what they are, with a way back', () => {
    expect(getAdminBreadcrumb('/admin/communications/templates/welcome')).toEqual({
      title: 'Email template',
      parent: { name: 'Communications', href: '/admin/communications' },
    })
  })
})
