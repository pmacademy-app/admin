/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { all, button, cleanup, click, one, press, render } from './helpers/dom'

// Rows open from the keyboard too, the drawer offers only the allowed next statuses (with the
// reason some of them need), unsafe links never become anchors, submitted text stays plain
// text, and a stale write says so and offers a reload.

const nav = vi.hoisted(() => ({ search: '', push: vi.fn(), refresh: vi.fn() }))
const api = vi.hoisted(() => ({ apiPatch: vi.fn(), apiPost: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: nav.refresh, prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => '/admin/builders',
}))
vi.mock('@/lib/api/client', () => api)

import { BuildersWorkspace, type BuildersWorkspaceProps } from '@/components/admin/builders/BuildersWorkspace'
import type { BuilderContributionEventRow, BuilderContributionRow } from '@/lib/builders/contribution-schema'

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

const drawer = () => one('[role="dialog"]')
const text = () => document.body.textContent ?? ''
const field = <T extends HTMLElement = HTMLTextAreaElement>(label: string) => {
  const element = all<HTMLLabelElement>('label').find((el) => el.textContent?.replace('*', '') === label)
  return document.getElementById(element?.htmlFor ?? '') as T | null
}
/** Types into a text box, or picks an option by its value. */
const fill = (label: string, value: string) =>
  act(async () => {
    const control = field<HTMLTextAreaElement | HTMLSelectElement>(label)
    if (!control) throw new Error(`No field called "${label}"`)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')?.set?.call(control, value)
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
const choices = () =>
  Array.from(field<HTMLSelectElement>('Move to')?.options ?? [])
    .map((option) => option.value)
    .filter(Boolean)

const openDrawer = (overrides: Partial<BuilderContributionRow> = {}, events: BuilderContributionEventRow[] = []) => {
  nav.search = `id=${ID}`
  return render(
    <BuildersWorkspace {...props({ detail: { status: 'ok', contribution: contribution(overrides), events } })} />
  )
}

beforeEach(() => {
  nav.search = ''
  nav.push.mockReset()
  nav.refresh.mockReset()
  api.apiPatch.mockReset()
  api.apiPost.mockReset()
})
afterEach(cleanup)

describe('Builders list', () => {
  it('says what is missing, without numbers, filters or a drawer, when the tables do not exist', async () => {
    nav.search = `id=${ID}`
    const { list, kpis } = props()
    await render(
      <BuildersWorkspace
        {...props({
          list: { ...list, items: [], total: 0, available: false },
          kpis: { ...kpis, total: 0, available: false },
          detail: { status: 'failed' },
        })}
      />
    )
    expect(text()).toContain('Builders is not set up in this database yet')
    expect(text()).toContain('the Builders tables in the database')
    expect(text()).not.toMatch(/\b0\b|Unavailable/)
    expect(all('input, select, [role="dialog"]')).toHaveLength(0)
  })

  it('shows counts that could not be read as unavailable, and a failed list as an error', async () => {
    const { list, kpis } = props()
    await render(
      <BuildersWorkspace
        {...props({ list: { ...list, items: [], total: 0, failed: true }, kpis: { ...kpis, failed: true } })}
      />
    )
    expect(text().match(/Unavailable/g)).toHaveLength(4)
    expect(one('[role="alert"]').textContent).toContain('The contributions could not be loaded.')
    expect(text()).not.toContain('No contributions')
  })

  it('renders table rows and phone cards for every contribution', async () => {
    await render(<BuildersWorkspace {...props()} />)
    const rows = all('tbody tr')
    expect(rows).toHaveLength(2)
    for (const part of ['PB-ABC234', 'Asha Rao', 'Ideas & Features', 'New']) expect(rows[0].textContent).toContain(part)
    const cards = all('.md\\:hidden li')
    expect(cards).toHaveLength(2)
    expect(cards[1].textContent).toContain('Glossary page')
    expect(cards[1].textContent).toContain('Accepted')
    expect(text()).toContain('2 contributions')
  })

  it('opens a contribution through ?id= in the URL, by click and by keyboard', async () => {
    await render(<BuildersWorkspace {...props()} />)
    await click(one('tbody tr'))
    await press(one('tbody tr'), 'Enter')
    expect(nav.push.mock.calls).toEqual(Array(2).fill([`/admin/builders?id=${ID}`, { scroll: false }]))
  })

  it('filters by a whole date only, not by each digit of the year', async () => {
    await render(<BuildersWorkspace {...props()} />)
    await fill('Submitted from', '0002-01-12')
    expect(nav.push).not.toHaveBeenCalled()
    expect((field('Submitted from') as HTMLInputElement).value).toBe('0002-01-12')

    await fill('Submitted from', '2026-01-12')
    expect(nav.push.mock.calls).toEqual([['/admin/builders?from=2026-01-12', { scroll: false }]])
  })

  it('labels every filter and clears them back to new contributions', async () => {
    nav.search = 'status=all&page=3'
    await render(<BuildersWorkspace {...props()} />)
    for (const label of ['Search', 'Status', 'Type', 'Submitted from', 'Submitted to', 'Sort by']) {
      expect(field(label), label).not.toBeNull()
    }
    await click(button('Clear filters'))
    expect(nav.push).toHaveBeenCalledWith('/admin/builders', { scroll: false })
  })
})

describe('Builders drawer', () => {
  it('shows only the allowed next statuses and asks for a reason when the rules need one', async () => {
    await openDrawer()
    expect(choices()).toEqual(['under_review', 'needs_info', 'accepted', 'closed'])
    expect(field('Reason')).toBeNull()
    await fill('Move to', 'closed')
    expect(field('Reason')).not.toBeNull()
    expect(button('Update status').disabled).toBe(true)
    await fill('Move to', 'accepted')
    expect(field('Reason')).toBeNull()
    expect(button('Update status').disabled).toBe(false)
  })

  it('does not send a reason typed for another status', async () => {
    api.apiPatch.mockResolvedValue({ ok: true, data: { auditRecorded: true } })
    await openDrawer()
    await fill('Move to', 'closed')
    await fill('Reason', 'Duplicate')
    await fill('Move to', 'accepted')
    await click(button('Update status'))
    expect(api.apiPatch.mock.calls[0][1]).toEqual({ expectedStatus: 'new', toStatus: 'accepted' })
    expect(one('[role="status"]').textContent).toContain('Moved to Accepted')
    expect(nav.refresh).toHaveBeenCalled()
  })

  it('asks what shipped when moving to shipped', async () => {
    await openDrawer({ status: 'accepted' })
    expect(choices()).toEqual(['shipped', 'closed'])
    await fill('Move to', 'shipped')
    expect(field('What shipped')).not.toBeNull()
  })

  it('has no status control once shipped', async () => {
    await openDrawer({ status: 'shipped' })
    expect(field('Move to')).toBeNull()
    expect(drawer().textContent).toContain('Shipped is final')
  })

  it('renders only safe https links as anchors and keeps submitted text as plain text', async () => {
    await openDrawer()
    const anchors = all<HTMLAnchorElement>('[role="dialog"] a[target="_blank"]')
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([
      'https://example.com/doc',
      'https://www.linkedin.com/in/asha',
    ])
    for (const a of anchors) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc')
      expect(a.textContent).toContain(a.getAttribute('href')!)
    }
    expect(all('a[href^="javascript:"], a[href^="http:"]')).toHaveLength(0)
    expect(all('[data-testid="builder-unsafe-link"]')).toHaveLength(2)

    const description = one('[data-testid="builder-description"]')
    expect(description.querySelector('b')).toBeNull()
    expect(description.textContent).toBe('First line <b>not bold</b>\nSecond line')
    expect(description.className).toContain('whitespace-pre-wrap')
    expect(drawer().textContent).toContain('Credit me by name with my LinkedIn')
  })

  it('builds the Email contributor mailto with the reference and title', async () => {
    await openDrawer()
    const mail = all('[role="dialog"] a').find((a) => a.textContent?.includes('Email contributor'))
    expect(mail?.getAttribute('href')).toBe(
      `mailto:asha@example.com?subject=${encodeURIComponent('[PB-ABC234] Dark mode for lessons')}`
    )
  })

  it('shows a reload hint and keeps the reason when the status write is stale (409)', async () => {
    api.apiPatch.mockResolvedValue({ ok: false, error: { kind: 'http', status: 409, code: 'STALE', message: 'changed' } })
    await openDrawer()
    await fill('Move to', 'needs_info')
    await fill('Reason', 'Need a mock-up')
    await click(button('Update status'))
    expect(api.apiPatch).toHaveBeenCalledWith(`/api/admin/builders/contributions/${ID}`, {
      expectedStatus: 'new',
      toStatus: 'needs_info',
      reason: 'Need a mock-up',
    })
    expect(one('[role="alert"]').textContent).toContain('Someone else changed this contribution')
    expect(field('Reason')!.value).toBe('Need a mock-up')
    await click(button('Reload'))
    expect(nav.refresh).toHaveBeenCalled()
  })

  it('adds a note, and says when the audit log missed it', async () => {
    api.apiPost.mockResolvedValue({ ok: true, data: { auditRecorded: false } })
    await openDrawer()
    await fill('Add a note', ' Call her on Monday ')
    await click(button('Add note'))
    expect(api.apiPost).toHaveBeenCalledWith(`/api/admin/builders/contributions/${ID}/notes`, {
      body: 'Call her on Monday',
    })
    expect(text()).toContain('It was saved, but the audit log could not record it.')
    expect(field('Add a note')!.value).toBe('')
  })

  it('renders the timeline with who, from and to, and the reason', async () => {
    const event = { contribution_id: ID, body: null, actor_id: null, actor_email: null }
    await openDrawer({ status: 'needs_info' }, [
      { ...event, id: 'e1', kind: 'submitted', from_status: null, to_status: 'new', created_at: '2026-11-30T10:00:00.000Z' },
      {
        ...event,
        id: 'e2',
        kind: 'status_change',
        from_status: 'new',
        to_status: 'needs_info',
        body: 'Need a mock-up',
        actor_id: 'a',
        actor_email: 'adm@example.com',
        created_at: '2026-11-30T12:00:00.000Z',
      },
    ])
    const events = all('[data-testid="builder-timeline-event"]')
    expect(events).toHaveLength(2)
    expect(events[0].textContent).toContain('Contributor')
    for (const part of ['adm@example.com', 'New', 'Needs more info', 'Need a mock-up']) {
      expect(events[1].textContent).toContain(part)
    }
  })
})
