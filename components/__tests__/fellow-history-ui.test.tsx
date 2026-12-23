/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { all, cleanup, click, one, render } from './helpers/dom'
import { fellowRequest } from './helpers/moderation-fixtures'

vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast: vi.fn() }) }))

import { FellowRequestsView } from '@/components/admin/users/FellowRequestsView'
import { FellowRequestHistory } from '@/components/admin/users/FellowRequestHistory'
import type { FellowHistoryEvent } from '@/lib/admin/fellow-request-service'

const HISTORY: FellowHistoryEvent[] = [
  { kind: 'request', at: '2026-01-01T00:00:00Z', requestId: 'old', status: 'rejected', reviewedAt: '2026-01-03T00:00:00Z', rejectionReason: 'Portfolio thin' },
  { kind: 'admin_grant', at: '2026-02-01T00:00:00Z', adminEmail: 'admin@example.test' },
  { kind: 'celebration', at: '2026-02-01T00:01:00Z', seen: true },
  { kind: 'admin_revoke', at: '2026-03-01T00:00:00Z', adminEmail: null },
  { kind: 'request', at: '2026-04-01T00:00:00Z', requestId: 'r1', status: 'pending', reviewedAt: null, rejectionReason: null },
]

const toggle = () => all<HTMLButtonElement>('button').find((el) => el.textContent?.includes('History'))

afterEach(cleanup)

describe('Fellow request history', () => {
  it('opens from the row and lists the events, oldest first', async () => {
    await render(
      <FellowRequestsView
        requests={[fellowRequest('r1', { history: HISTORY })]}
        status="pending"
        isLoading={false}
        refresh={vi.fn()}
      />
    )
    expect(toggle()?.textContent).toContain('History (5)')
    expect(toggle()?.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('ol')).toBeNull()

    await click(toggle()!)
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(toggle()!.getAttribute('aria-controls')!)?.contains(one('ol'))).toBe(true)

    const items = Array.from(one('ol').querySelectorAll('li')).map((li) => li.textContent ?? '')
    expect(items).toHaveLength(5)
    expect(items[0]).toContain('Request declined')
    expect(items[0]).toContain('Portfolio thin')
    expect(items[1]).toContain('Title given by an admin')
    expect(items[1]).toContain('admin@example.test')
    expect(items[2]).toContain('Congratulations sent')
    expect(items[2]).toContain('seen')
    expect(items[3]).toContain('Title removed by an admin')
    expect(items[4]).toContain('Request pending (this request)')
    expect(document.body.textContent).toContain('45 days')
    expect(one('ol').textContent).not.toContain('rejected')
  })

  it('never calls Fellow a certificate or credential', async () => {
    await render(<FellowRequestHistory history={HISTORY} currentRequestId="r1" />)
    await click(toggle()!)
    expect(document.body.textContent?.toLowerCase()).not.toMatch(/certificate|credential/)
  })

  it('shows nothing when the history is empty or missing', async () => {
    await render(<FellowRequestHistory history={[]} currentRequestId="r1" />)
    expect(toggle()).toBeUndefined()
    await render(<FellowRequestHistory history={undefined} currentRequestId="r1" />)
    expect(toggle()).toBeUndefined()
  })
})
