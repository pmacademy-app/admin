/**
 * @vitest-environment jsdom
 */
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'
import { AdminIncidentDetails } from '@/components/admin/system/AdminIncidentDetails'
import { AdminSystemAlertsView } from '@/components/admin/system/AdminSystemAlertsView'
import { AdminSystemAuditView } from '@/components/admin/system/AdminSystemAuditView'
import { AdminSystemErrorsView } from '@/components/admin/system/AdminSystemErrorsView'
import type { AdminAuditEntry, AdminErrorGroup } from '@/lib/admin/types'
import { all, button, cleanup, click, deferred, one, render, type, wait } from './helpers/dom'
import { router } from './helpers/live-navigation'

vi.mock('next/navigation', () => import('./helpers/live-navigation'))
const toast = vi.fn()
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))

const DAY = 86_400_000
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString()

const group = (n: number, overrides: Partial<AdminErrorGroup> = {}): AdminErrorGroup => ({
  fingerprint: `fp-${n}`,
  severity: 'error',
  category: 'queue',
  operation: 'queue.process_batch',
  message: `Problem ${n}`,
  status: 'new',
  nextAction: null,
  rows: 1,
  latestId: `row-${n}`,
  needsAttention: true,
  firstSeen: daysAgo(2),
  lastSeen: daysAgo(1),
  occurrences: n,
  ...overrides,
})

const summary = (needsAttention: number, open = needsAttention) => ({
  needsAttention,
  attentionWindowDays: 7,
  open: { total: open, critical: 0, error: open, warning: 0 },
  new: open,
  acknowledged: 0,
})

const page = (groups: AdminErrorGroup[], extra: Record<string, unknown> = {}) => ({
  success: true,
  groups,
  total: groups.length,
  page: 1,
  pageSize: 100,
  totalPages: 1,
  ignoredHidden: 0,
  summary: summary(groups.filter((g) => g.needsAttention).length, groups.length),
  ...extra,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const failure = (message: string, status = 500) => json({ success: false, error: message, code: 'FAILED' }, status)

type Handler = (query: URLSearchParams, init: RequestInit | undefined) => Response | Promise<Response>
const requests: Array<{ method: string; url: URL; body: unknown }> = []

function serve(handler: Handler) {
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ method: init?.method ?? 'GET', url, body })
    return handler(url.searchParams, init)
  })
}

const show = async (view: React.ReactNode, query: string) => {
  window.history.replaceState(null, '', `/admin/system?${query}`)
  await render(<SWRConfig value={{ provider: () => new Map() }}>{view}</SWRConfig>)
  await wait(20)
}

async function choose(label: string, value: string) {
  const field = all<HTMLLabelElement>('label').find((el) => el.textContent?.trim() === label)
  const select = document.getElementById(field?.htmlFor ?? '') as HTMLSelectElement
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

/** The table and the phone cards show the same rows, so only the table is read. */
const rows = () => all('tbody tr').map((row) => row.textContent ?? '')
const patches = () => requests.filter((request) => request.method === 'PATCH')

beforeEach(() => {
  requests.length = 0
  toast.mockClear()
  router.refresh.mockClear()
})
afterEach(async () => {
  await cleanup()
  vi.unstubAllGlobals()
})

describe('Alerts', () => {
  it('opens on the alerts that need attention, one page per request', async () => {
    serve((query) => {
      const number = Number(query.get('page'))
      return json(page([group(number)], { page: number, total: 120, totalPages: 3, summary: summary(120, 300) }))
    })
    await show(<AdminSystemAlertsView />, 'tab=alerts')

    expect(requests).toHaveLength(1)
    expect(requests[0].url.search).toBe('?needsAttention=true&page=1&pageSize=50')
    expect(document.body.textContent).toContain('120 need attention. 300 open in all')

    await click(button('Page 3'))
    await wait(20)
    expect(requests).toHaveLength(2)
    expect(requests[1].url.search).toBe('?needsAttention=true&page=3&pageSize=50')
    expect(rows().join()).toContain('Problem 3')
  })

  it('resolves the selected alerts at once, then refreshes the sidebar', async () => {
    const answer = deferred<Response>()
    let resolved = false
    serve((_query, init) => {
      if (init?.method === 'PATCH') {
        resolved = true
        return answer.promise
      }
      return json(page(resolved ? [group(3)] : [group(1), group(2), group(3)]))
    })
    await show(<AdminSystemAlertsView />, 'tab=alerts')

    await click(one('tbody [aria-label="Select: Problem 1"]'))
    await click(one('tbody [aria-label="Select: Problem 2"]'))
    expect(one('[aria-label="Selected alerts"]').textContent).toContain('2 selected')
    await click(one('[aria-label="Selected alerts"] button:last-child'))

    expect(rows()).toHaveLength(1)
    expect(toast).not.toHaveBeenCalled()

    await act(async () => answer.resolve(json({ success: true, status: 'resolved', matchedGroups: 2, changedGroups: 2, changedRows: 9 })))
    await wait(20)
    expect(patches()[0].body).toEqual({ fingerprints: ['fp-1', 'fp-2'], status: 'resolved' })
    expect(toast).toHaveBeenCalledWith('2 alerts resolved.', 'success')
    expect(router.refresh).toHaveBeenCalled()
    expect(rows()).toHaveLength(1)
  })

  it('selects an alert by a tap next to its checkbox, without opening it', async () => {
    serve(() => json(page([group(1), group(2)])))
    await show(<AdminSystemAlertsView />, 'tab=alerts')
    const box = one<HTMLInputElement>('li input[aria-label="Select: Problem 1"]')
    await click(box.closest('label')!)
    expect(box.checked).toBe(true)
    expect(document.body.textContent).toContain('1 selected')
    expect(document.querySelector('[role="dialog"]')).toBeNull()

    const everything = all<HTMLLabelElement>('label').find((el) => el.textContent === 'Select all')!
    await click(everything)
    expect(document.body.textContent).toContain('2 selected')
  })

  it('has its filters behind a button on a phone, which says how many are on', async () => {
    serve(() => json(page([group(1)])))
    await show(<AdminSystemAlertsView />, 'tab=alerts&severity=error&q=queue')
    const toggle = button('Filters (2)')
    const filters = document.getElementById(toggle.getAttribute('aria-controls')!)!
    const isHiddenOnPhone = () => filters.className.includes('max-md:hidden')

    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(isHiddenOnPhone()).toBe(true)
    for (const label of ['Search', 'Severity', 'Area', 'App']) expect(filters.textContent).toContain(label)
    // What the list shows, and the way back to all of it, stay in view.
    expect(filters.textContent).not.toContain('Needs attention')
    expect(filters.contains(button('Clear filters'))).toBe(false)

    await click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(isHiddenOnPhone()).toBe(false)

    await click(button('Clear filters'))
    expect(button('Filters')).toBe(toggle)
  })

  it('puts the rows back and says why when the change fails', async () => {
    serve((_query, init) =>
      init?.method === 'PATCH' ? failure('Not every alert could be updated.') : json(page([group(1), group(2)]))
    )
    await show(<AdminSystemAlertsView />, 'tab=alerts')
    await click(one('tbody [aria-label="Resolve: Problem 1"]'))
    await wait(20)

    expect(rows()).toHaveLength(2)
    expect(toast).toHaveBeenCalledExactlyOnceWith('Not every alert could be updated.', 'error')
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('keeps acknowledged alerts in the list of all open ones', async () => {
    serve((_query, init) =>
      init?.method === 'PATCH'
        ? json({ success: true, status: 'acknowledged', matchedGroups: 1, changedGroups: 1, changedRows: 1 })
        : json(page([group(1), group(2, { status: 'acknowledged', needsAttention: false })]))
    )
    await show(<AdminSystemAlertsView />, 'tab=alerts&view=open')
    expect(requests[0].url.searchParams.get('status')).toBe('open')
    await click(one('tbody [aria-label="Acknowledge: Problem 1"]'))
    expect(rows()).toHaveLength(2)
  })

  it('says how many alerts are old before it resolves them', async () => {
    serve((query, init) => {
      if (init?.method === 'PATCH') {
        return json({ success: true, status: 'resolved', matchedGroups: 1, changedGroups: 1, changedRows: 4 })
      }
      const days = (query.get('countOlderThanDays') ?? '').split(',').map(Number)
      const olderThan = days.map((n) => ({ days: n, groups: n > 60 ? 0 : n === 60 ? 1 : 4030, ignored: n < 60 ? 12 : 0 }))
      return json(page([group(1)], { olderThan }))
    })
    await show(<AdminSystemAlertsView />, 'tab=alerts')
    await click(button('Resolve old alerts'))
    await wait(20)
    // Counted by the server, in one request, by the rule that resolves them.
    expect(requests).toHaveLength(2)
    expect(requests[1].url.searchParams.get('countOlderThanDays')).toBe('7,14,30,60,90')
    const dialog = one('[role="alertdialog"]')
    expect(dialog.textContent).toContain('4,030 alerts will be resolved, including 12 ignored alerts.')
    expect(dialog.textContent).toContain('60 days (1 alert)')

    await choose('Not seen for', '90')
    expect(dialog.textContent).toContain('No open alert is that old.')
    expect(button('Resolve').disabled).toBe(true)

    await choose('Not seen for', '60')
    expect(dialog.textContent).toContain('1 alert will be resolved.')
    await click(button('Resolve 1 alert'))
    await wait(20)
    expect(patches()[0].body).toEqual({ olderThanDays: 60, status: 'resolved' })
    expect(toast).toHaveBeenCalledWith('1 old alert resolved.', 'success')
  })

  it('cannot resolve old alerts it could not count', async () => {
    serve((query) => (query.has('countOlderThanDays') ? failure('No.') : json(page([group(1)]))))
    await show(<AdminSystemAlertsView />, 'tab=alerts')
    await click(button('Resolve old alerts'))
    await wait(20)
    expect(one('[role="alertdialog"]').textContent).toContain('could not be counted')
    expect(button('Resolve').disabled).toBe(true)
  })
})

describe('Errors', () => {
  it('never shows the rows of the old filter as the answer to a new one', async () => {
    const answer = deferred<Response>()
    serve((query) => (query.get('severity') === 'critical' ? answer.promise : json(page([group(1)]))))
    await show(<AdminSystemErrorsView />, 'tab=errors')
    expect(rows()).toHaveLength(1)

    await choose('Severity', 'critical')
    expect(window.location.search).toContain('severity=critical')
    expect(all('[aria-busy="true"] tbody tr')).toHaveLength(1)

    await act(async () => answer.resolve(failure('The log is not answering.')))
    await wait(20)
    expect(rows()).toHaveLength(0)
    expect(document.body.textContent).toContain('The log is not answering.')
  })

  it('reads its filters from the address', async () => {
    serve(() => json(page([group(1)])))
    await show(<AdminSystemErrorsView />, 'tab=errors&category=auth&page=3')
    const { searchParams } = requests[0].url
    expect(searchParams.get('category')).toBe('auth')
    expect(searchParams.get('page')).toBe('3')

    await choose('Area', 'cron')
    expect(window.location.search).toBe('?tab=errors&category=cron')
  })

  it('says so when the log could not be read, instead of showing it as empty', async () => {
    serve(() => json({ ...page([]), failed: true }))
    await show(<AdminSystemErrorsView />, 'tab=errors')
    expect(document.body.textContent).toContain('The error log could not be loaded.')
    expect(document.body.textContent).not.toContain('No errors')
  })
})

describe('Error details', () => {
  it('names the app the way the rest of the page does', async () => {
    const view = await render(<AdminIncidentDetails details={{ app: 'web', release: '3f2a91c' }} />)
    expect(view.textContent).toContain('Learner site')
    expect(view.textContent).toContain('3f2a91c')
  })
})

describe('Audit log', () => {
  const entry: AdminAuditEntry = {
    id: 'a1',
    adminId: 'admin-1',
    adminEmail: 'owner@example.test',
    action: 'update_email_settings',
    label: 'Changed email settings',
    targetResource: 'settings',
    targetId: 'email',
    details: {
      changes: {
        dailySendLimit: { from: 100, to: 250 },
        emailEnabled: { from: true, to: false },
        fieldOptions: {
          from: { goal: [{ id: 'a', label: 'Get a job' }] },
          to: { goal: [{ id: 'a', label: 'Get a job' }, { id: 'b', label: 'Explore' }] },
        },
      },
    },
    createdAt: '2026-12-20T10:00:00.000Z',
  }

  it('names the action and shows what it changed', async () => {
    serve(() => json({ success: true, entries: [entry], total: 1, page: 1, pageSize: 25, totalPages: 1 }))
    await show(<AdminSystemAuditView />, 'tab=audit')
    expect(rows()[0]).toContain('Changed email settings')
    expect(rows()[0]).not.toContain('update_email_settings')

    await click(one('tbody tr'))
    const changes = all('[role="dialog"] li').map((item) => item.textContent)
    expect(changes).toEqual([
      'Daily send limitBefore100After250',
      'Email enabledBeforeYesAfterNo',
      'Onboarding choicesBeforeGoal: Get a jobAfterGoal: Get a job, Explore',
    ])
  })

  it('goes to the last page when the address asks for one that does not exist', async () => {
    serve((params) => {
      const page = Number(params.get('page'))
      return json({ success: true, entries: page > 2 ? [] : [entry], total: 26, page, pageSize: 25, totalPages: 2 })
    })
    await show(<AdminSystemAuditView />, 'tab=audit&page=9')
    expect(new URLSearchParams(window.location.search).get('page')).toBe('2')
    expect(rows()).toHaveLength(1)
    expect(document.body.textContent).not.toContain('No actions')
  })

  it('asks for nothing while a year is being typed, and keeps what was typed', async () => {
    serve(() => json({ success: true, entries: [], total: 0, page: 1, pageSize: 25, totalPages: 1 }))
    await show(<AdminSystemAuditView />, 'tab=audit')
    const from = all<HTMLInputElement>('input[type="date"]')[0]
    for (const typed of ['0002-01-12', '0020-01-12', '0202-01-12']) {
      await type(from, typed)
      await wait(20)
      expect(from.value).toBe(typed)
    }
    expect(requests).toHaveLength(1)
    expect(window.location.search).toBe('?tab=audit')

    await type(from, '2026-01-12')
    await wait(20)
    expect(requests.at(-1)?.url.searchParams.get('from')).toBe('2026-01-12')
  })

  it('sends plain days, which the server reads as India time', async () => {
    serve(() => json({ success: true, entries: [], total: 0, page: 1, pageSize: 25, totalPages: 1 }))
    await show(<AdminSystemAuditView />, 'tab=audit&from=2026-12-01&to=2026-12-02')
    expect(requests[0].url.searchParams.get('from')).toBe('2026-12-01')
    expect(requests[0].url.searchParams.get('to')).toBe('2026-12-02')
    expect(document.body.textContent).toContain('No actions match')
  })
})
