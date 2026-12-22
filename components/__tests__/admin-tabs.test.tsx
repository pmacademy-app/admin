/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { all, cleanup, click, one, press, render } from './helpers/dom'

const nav = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }) }))
vi.mock('next/link', () => ({
  default: ({
    onNavigate,
    scroll,
    ...props
  }: React.ComponentProps<'a'> & { scroll?: boolean; onNavigate?: (e: { preventDefault(): void }) => void }) => (
    <a
      {...props}
      data-scroll={scroll}
      onClick={(event) => {
        event.preventDefault()
        onNavigate?.({ preventDefault() {} })
      }}
    />
  ),
}))

import { AdminLinkTabs, AdminTabPanel, AdminTabs } from '@/components/admin/ui/AdminTabs'

afterEach(async () => {
  await cleanup()
  nav.push.mockClear()
})

const TABS = [
  { id: 'health', label: 'Health' },
  { id: 'alerts', label: 'Alerts', count: 1200 },
  { id: 'audit', label: 'Audit log', count: 0, marker: 'Unsaved changes' },
] as const

describe('AdminLinkTabs', () => {
  const linkTabs = TABS.map((tab) => ({ ...tab, href: `/admin/system?tab=${tab.id}` }))

  it('is a named list of links with the open one marked as the current page', async () => {
    await render(<AdminLinkTabs label="System sections" tabs={linkTabs} active="alerts" />)
    expect(one('nav').getAttribute('aria-label')).toBe('System sections')
    expect(all('[role="tab"]')).toHaveLength(0)
    expect(all('a[aria-current="page"]').map((a) => a.getAttribute('href'))).toEqual(['/admin/system?tab=alerts'])
  })

  it('goes to the tab without jumping to the top of the page', async () => {
    await render(<AdminLinkTabs label="System sections" tabs={linkTabs} active="health" />)
    await click(all('a')[2])
    expect(nav.push).toHaveBeenCalledWith('/admin/system?tab=audit', { scroll: false })
  })

  it('shows a count above zero, and says what a dot means', async () => {
    await render(<AdminLinkTabs label="System sections" tabs={linkTabs} active="health" />)
    expect(all('a').map((a) => a.textContent)).toEqual(['Health', 'Alerts1,200', 'Audit logUnsaved changes'])
  })
})

describe('AdminTabs', () => {
  function Tabs({ activation, onChange }: { activation?: 'auto' | 'manual'; onChange?: (id: string) => void }) {
    const [active, setActive] = React.useState<(typeof TABS)[number]['id']>('health')
    return (
      <>
        <AdminTabs
          label="Views"
          idBase="views"
          tabs={TABS}
          active={active}
          activation={activation}
          onChange={(id) => {
            setActive(id)
            onChange?.(id)
          }}
        />
        <AdminTabPanel idBase="views" id={active}>
          {active}
        </AdminTabPanel>
      </>
    )
  }
  const tabs = () => all('[role="tab"]')
  const selected = () => tabs().findIndex((tab) => tab.getAttribute('aria-selected') === 'true')

  it('ties each tab to its panel and keeps one tab in the tab order', async () => {
    await render(<Tabs />)
    const panel = one('[role="tabpanel"]')
    expect(tabs()[0].getAttribute('aria-controls')).toBe(panel.id)
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs()[0].id)
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, -1, -1])
  })

  it.each([
    ['ArrowRight', 0, 1],
    ['ArrowLeft', 0, 2],
    ['End', 0, 2],
    ['Home', 2, 0],
    ['ArrowRight', 2, 0],
  ])('%s from tab %i opens tab %i', async (key, from, to) => {
    await render(<Tabs />)
    await click(tabs()[from])
    tabs()[from].focus()
    expect(await press(tabs()[from], key)).toBe(false)
    expect(selected()).toBe(to)
    expect(document.activeElement).toBe(tabs()[to])
  })

  it('only moves focus when tabs are opened by hand', async () => {
    const onChange = vi.fn()
    await render(<Tabs activation="manual" onChange={onChange} />)
    tabs()[0].focus()
    await press(tabs()[0], 'ArrowRight')
    expect(document.activeElement).toBe(tabs()[1])
    expect(onChange).not.toHaveBeenCalled()
    await click(tabs()[1])
    expect(onChange).toHaveBeenCalledWith('alerts')
  })
})
