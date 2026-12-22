/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Prodily Builders workspace: rows and phone cards render, the drawer offers only the allowed
// next statuses (with a required reason when the rules say so), unsafe links never become
// anchors, submitted text stays plain text, and a stale write shows a reload hint.

const nav = vi.hoisted(() => ({ search: '', push: vi.fn(), refresh: vi.fn() }))
const api = vi.hoisted(() => ({ apiPatch: vi.fn(), apiPost: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: nav.refresh, prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/admin/builders',
}))
vi.mock('@/lib/api/client', () => api)
// Base UI's drawer portals out of the test container; the workspace only needs its content.
vi.mock('@/components/admin/ui/AdminDrawer', () => ({
  AdminDrawer: ({ open, title, children }: { open: boolean; title: string; children: React.ReactNode }) =>
    open ? (
      <div data-testid="admin-drawer">
        <h2>{title}</h2>
        {children}
      </div>
    ) : null,
}))

import { BuildersWorkspace, type BuildersWorkspaceProps } from '@/components/admin/builders/BuildersWorkspace'
import type { BuilderContributionRow } from '@/lib/builders/contribution-schema'

const ID = '11111111-2222-4333-8444-555555555555'

function contribution(overrides: Partial<BuilderContributionRow> = {}): BuilderContributionRow {
  return {
    id: ID,
    reference: 'PB-ABC234',
    user_id: null,
    name: 'Asha Rao',
    email: 'asha@example.com',
    linkedin_url: 'https://www.linkedin.com/in/asha',
    contribution_type: 'ideas_features',
    title: 'Dark mode for lessons',
    description: 'First line <b>not bold</b>\nSecond line',
    links: ['https://example.com/doc', 'http://insecure.example.com/x', 'javascript:alert(1)'],
    status: 'new',
    credit_preference: 'name_and_linkedin',
    terms_version: '2026-11-30',
    terms_accepted_at: '2026-11-30T10:00:00.000Z',
    decision_reason: null,
    outcome_note: null,
    first_reviewed_at: null,
    status_changed_at: '2026-11-30T10:00:00.000Z',
    closed_at: null,
    created_at: '2026-11-30T10:00:00.000Z',
    updated_at: '2026-11-30T11:00:00.000Z',
    ...overrides,
  }
}

function props(overrides: Partial<BuildersWorkspaceProps> = {}): BuildersWorkspaceProps {
  const c = contribution()
  return {
    list: {
      items: [
        c,
        { ...c, id: '22222222-2222-4333-8444-555555555555', reference: 'PB-DEF567', title: 'Glossary page', status: 'accepted' },
      ],
      total: 2,
      page: 1,
      pageSize: 25,
      filters: { status: 'all', type: null, from: null, to: null, q: '', sort: 'newest', page: 1 },
      available: true,
      failed: false,
    },
    kpis: {
      total: 2,
      byStatus: { new: 1, under_review: 0, needs_info: 0, accepted: 1, shipped: 0, closed: 0 },
      available: true,
      failed: false,
    },
    detail: null,
    ...overrides,
  }
}

let container: HTMLDivElement
let root: Root

function render(ui: React.ReactElement) {
  act(() => {
    root.render(ui)
  })
}

function selectValue(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
  act(() => {
    setter.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function typeInto(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const drawer = () => container.querySelector('[data-testid="admin-drawer"]') as HTMLElement | null
const statusSelect = () => container.querySelector('select[aria-label="Move to status"]') as HTMLSelectElement | null

beforeEach(() => {
  nav.search = ''
  nav.push.mockReset()
  nav.refresh.mockReset()
  api.apiPatch.mockReset()
  api.apiPost.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('BuildersWorkspace', () => {
  it('says Builders is not set up, without zeros or filters, when the tables are missing', () => {
    const { list, kpis } = props()
    render(
      <BuildersWorkspace
        {...props({
          list: { ...list, items: [], total: 0, available: false },
          kpis: { ...kpis, total: 0, available: false },
        })}
      />
    )
    expect(container.textContent).toContain('Builders is not set up yet')
    expect(container.textContent).toContain('Unavailable')
    expect(container.textContent).not.toMatch(/\b0\b/)
    expect(container.querySelector('input, select')).toBeNull()
  })

  it('renders table rows and phone cards for every contribution', () => {
    render(<BuildersWorkspace {...props()} />)
    const rows = container.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('PB-ABC234')
    expect(rows[0].textContent).toContain('Asha Rao')
    expect(rows[0].textContent).toContain('Ideas & Features')
    expect(rows[0].textContent).toContain('New')
    const cards = container.querySelectorAll('.md\\:hidden li')
    expect(cards).toHaveLength(2)
    expect(cards[1].textContent).toContain('Glossary page')
    expect(cards[1].textContent).toContain('Accepted')
    expect(container.textContent).toContain('2 contributions')
  })

  it('opens a contribution through ?id= in the URL', () => {
    render(<BuildersWorkspace {...props()} />)
    act(() => {
      ;(container.querySelector('tbody tr') as HTMLElement).click()
    })
    expect(nav.push).toHaveBeenCalledWith(`/admin/builders?id=${ID}`, { scroll: false })
  })

  it('shows only the allowed next statuses and asks for a reason when the rules need one', () => {
    nav.search = `id=${ID}`
    render(<BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution(), events: [] } })} />)
    expect(drawer()).not.toBeNull()
    const options = Array.from(statusSelect()!.options).map((o) => o.value).filter(Boolean)
    expect(options).toEqual(['under_review', 'needs_info', 'accepted', 'closed'])
    expect(container.querySelector('textarea[aria-label="Reason"]')).toBeNull()
    selectValue(statusSelect()!, 'closed')
    expect(container.querySelector('textarea[aria-label="Reason"]')).not.toBeNull()
    selectValue(statusSelect()!, 'accepted')
    expect(container.querySelector('textarea[aria-label="Reason"]')).toBeNull()
  })

  it('asks for an outcome note when moving to shipped, and has no control once shipped', () => {
    nav.search = `id=${ID}`
    render(
      <BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution({ status: 'accepted' }), events: [] } })} />
    )
    expect(Array.from(statusSelect()!.options).map((o) => o.value).filter(Boolean)).toEqual(['shipped', 'closed'])
    selectValue(statusSelect()!, 'shipped')
    expect(container.querySelector('textarea[aria-label="Outcome note"]')).not.toBeNull()

    render(
      <BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution({ id: 'other', status: 'shipped' }), events: [] } })} />
    )
    expect(statusSelect()).toBeNull()
    expect(drawer()!.textContent).toContain('Shipped is final')
  })

  it('renders only safe https links as anchors and keeps submitted text as plain text', () => {
    nav.search = `id=${ID}`
    render(<BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution(), events: [] } })} />)
    const anchors = Array.from(drawer()!.querySelectorAll('a[target="_blank"]'))
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([
      'https://www.linkedin.com/in/asha',
      'https://example.com/doc',
    ])
    for (const a of anchors) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc')
      expect(a.textContent).toContain(a.getAttribute('href')!)
    }
    expect(drawer()!.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(drawer()!.querySelector('a[href^="http:"]')).toBeNull()
    expect(drawer()!.querySelectorAll('[data-testid="builder-unsafe-link"]')).toHaveLength(2)

    const description = drawer()!.querySelector('[data-testid="builder-description"]')!
    expect(description.querySelector('b')).toBeNull()
    expect(description.textContent).toBe('First line <b>not bold</b>\nSecond line')
    expect(description.className).toContain('whitespace-pre-wrap')
    expect(drawer()!.textContent).toContain('Credit me by name with my LinkedIn')
  })

  it('builds the Email contributor mailto with the reference and title', () => {
    nav.search = `id=${ID}`
    render(<BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution(), events: [] } })} />)
    const mail = Array.from(drawer()!.querySelectorAll('a')).find((a) => a.textContent?.includes('Email contributor'))!
    expect(mail.getAttribute('href')).toBe(
      `mailto:asha@example.com?subject=${encodeURIComponent('[PB-ABC234] Dark mode for lessons')}`
    )
  })

  it('shows a reload hint when the status write is stale (409)', async () => {
    nav.search = `id=${ID}`
    api.apiPatch.mockResolvedValue({
      ok: false,
      error: { kind: 'http', status: 409, code: 'STALE', message: 'changed' },
    })
    render(<BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution(), events: [] } })} />)
    selectValue(statusSelect()!, 'needs_info')
    typeInto(container.querySelector('textarea[aria-label="Reason"]') as HTMLTextAreaElement, 'Need a mock-up')
    await act(async () => {
      ;(container.querySelector('form') as HTMLFormElement).requestSubmit()
    })
    expect(api.apiPatch).toHaveBeenCalledWith(`/api/admin/builders/contributions/${ID}`, {
      expectedStatus: 'new',
      toStatus: 'needs_info',
      reason: 'Need a mock-up',
    })
    const alert = drawer()!.querySelector('[role="alert"]')!
    expect(alert.textContent).toContain('Someone else changed this contribution')
    const reload = Array.from(alert.querySelectorAll('button')).find((b) => b.textContent?.includes('Reload'))!
    act(() => reload.click())
    expect(nav.refresh).toHaveBeenCalled()
  })

  it('renders the timeline with who, from and to, and the reason', () => {
    nav.search = `id=${ID}`
    render(
      <BuildersWorkspace
        {...props({
          detail: {
            status: 'ok',
            contribution: contribution({ status: 'needs_info' }),
            events: [
              { id: 'e1', contribution_id: ID, kind: 'submitted', from_status: null, to_status: 'new', body: null, actor_id: null, actor_email: null, created_at: '2026-11-30T10:00:00.000Z' },
              { id: 'e2', contribution_id: ID, kind: 'status_change', from_status: 'new', to_status: 'needs_info', body: 'Need a mock-up', actor_id: 'a', actor_email: 'adm@example.com', created_at: '2026-11-30T12:00:00.000Z' },
            ],
          },
        })}
      />
    )
    const events = drawer()!.querySelectorAll('[data-testid="builder-timeline-event"]')
    expect(events).toHaveLength(2)
    expect(events[0].textContent).toContain('Contributor')
    expect(events[1].textContent).toContain('adm@example.com')
    expect(events[1].textContent).toContain('New')
    expect(events[1].textContent).toContain('Needs more info')
    expect(events[1].textContent).toContain('Need a mock-up')
  })
})
