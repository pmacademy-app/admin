/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { act } from 'react'
import { button, cleanup, click, deferred, render, wait } from './helpers/dom'
import { ok, pageText, refused } from './helpers/comms'

// The number of people is what an admin confirms. One that was counted for an earlier question may
// be wrong by now, so it is never handed out, not even for a single render.

const api = vi.hoisted(() => ({ apiPost: vi.fn() }))
vi.mock('@/lib/api/client', async (original) => ({ ...(await original<object>()), ...api }))

import { AudiencePreview } from '@/components/admin/communications/AudiencePreview'
import {
  useAudienceCount,
  useAudienceSample,
  type AudienceRequest,
} from '@/components/admin/communications/use-audience'
import { AdminButton } from '@/components/admin/ui/AdminButton'

const everyone: AudienceRequest = { channel: 'email', filters: {}, templateKey: 'auth.welcome' }
const learners: AudienceRequest = { channel: 'email', filters: { role: 'learner' }, templateKey: 'auth.welcome' }

let answer: (url: string, body: { filters: object }) => unknown
let seen: Record<string, unknown[]>

beforeEach(() => {
  seen = {}
  // A busy machine: whatever waits for the next frame does not get it during the test.
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
  api.apiPost.mockReset().mockImplementation(async (url: string, body: { filters: object }) => answer(url, body))
})
afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
})

const requests = () => api.apiPost.mock.calls.length

function Count({ name = 'count', request }: { name?: string; request: AudienceRequest | null }) {
  const { count, isFailed, retry } = useAudienceCount(request)
  ;(seen[name] ??= []).push(isFailed ? 'failed' : count)
  return <AdminButton onClick={retry}>{name}</AdminButton>
}

function Sample({ request }: { request: AudienceRequest | null }) {
  const { sample, isFailed } = useAudienceSample(request)
  ;(seen.sample ??= []).push(isFailed ? 'failed' : (sample?.[0]?.name ?? null))
  return null
}

describe('the number of people', () => {
  it('is counted again on a new visit, and the old number is never handed out', async () => {
    answer = () => ok({ count: 40 })
    await render(<Count request={everyone} />)
    expect(seen.count.at(-1)).toBe(40)
    await render(null)

    seen = {}
    answer = () => ok({ count: 761 })
    await render(<Count request={everyone} />)
    expect(seen.count.at(-1)).toBe(761)
    expect(seen.count).not.toContain(40)
  })

  it('is counted again when a dialog that stays mounted opens again', async () => {
    answer = () => ok({ count: 40 })
    await render(<Count request={everyone} />)
    await render(<Count request={null} />)

    seen = {}
    answer = () => ok({ count: 761 })
    await render(<Count request={everyone} />)
    expect(seen.count.at(-1)).toBe(761)
    expect(seen.count).not.toContain(40)
  })

  it('is counted again when someone goes back to earlier filters', async () => {
    answer = () => ok({ count: 40 })
    await render(<Count request={everyone} />)
    const slow = deferred<unknown>()
    answer = () => slow.promise
    await render(<Count request={learners} />)

    seen = {}
    answer = () => ok({ count: 41 })
    await render(<Count request={everyone} />)
    expect(seen.count.at(-1)).toBe(41)
    expect(seen.count).not.toContain(40)

    // The answer to the question in between comes too late to matter.
    await act(async () => slow.resolve(ok({ count: 7 })))
    expect(seen.count).not.toContain(7)
  })

  it('does not hand out the failure of an earlier visit', async () => {
    answer = () => refused('INTERNAL', 'No.')
    await render(<Count request={everyone} />)
    expect(seen.count.at(-1)).toBe('failed')
    await render(null)

    seen = {}
    answer = () => ok({ count: 40 })
    await render(<Count request={everyone} />)
    expect(seen.count).not.toContain('failed')
    expect(seen.count.at(-1)).toBe(40)
  })

  it('can be asked for again after it failed', async () => {
    answer = () => refused('INTERNAL', 'No.')
    await render(<Count request={everyone} />)
    answer = () => ok({ count: 40 })
    await click(button('count'))
    expect(seen.count.at(-1)).toBe(40)
  })
})

describe('parts of the screen that are open together', () => {
  it('share one request', async () => {
    const slow = deferred<unknown>()
    answer = () => slow.promise
    await render(<Count name="preview" request={everyone} />)
    await render(
      <>
        <Count name="preview" request={everyone} />
        <Count name="dialog" request={everyone} />
      </>
    )
    await act(async () => slow.resolve(ok({ count: 40 })))
    expect(requests()).toBe(1)
    expect([seen.preview.at(-1), seen.dialog.at(-1)]).toEqual([40, 40])
  })

  it('agree on the newest number, and the one that opened last never had the old one', async () => {
    answer = () => ok({ count: 40 })
    await render(<Count name="preview" request={everyone} />)
    answer = () => ok({ count: 43 })
    await render(
      <>
        <Count name="preview" request={everyone} />
        <Count name="dialog" request={everyone} />
      </>
    )
    expect(requests()).toBe(2)
    expect(seen.dialog).not.toContain(40)
    expect([seen.preview.at(-1), seen.dialog.at(-1)]).toEqual([43, 43])
  })

  it('do not take over a request that was made before they were opened', async () => {
    const old = deferred<unknown>()
    answer = () => old.promise
    await render(<Count request={everyone} />)
    await render(null)

    answer = () => ok({ count: 761 })
    await render(<Count request={everyone} />)
    await act(async () => old.resolve(ok({ count: 40 })))
    expect(seen.count).not.toContain(40)
    expect(seen.count.at(-1)).toBe(761)
  })
})

describe('the example people', () => {
  const person = (name: string) => ok({ sample: [{ id: name, name, email: 'someone@example.test' }] })

  it('are read again on a new visit, and the old ones are never handed out', async () => {
    answer = () => person('Asha')
    await render(<Sample request={everyone} />)
    expect(seen.sample.at(-1)).toBe('Asha')
    await render(null)

    seen = {}
    answer = () => person('Ravi')
    await render(<Sample request={everyone} />)
    expect(seen.sample.at(-1)).toBe('Ravi')
    expect(seen.sample).not.toContain('Asha')
  })
})

describe('the preview', () => {
  it('counts again when a filter is changed and put back before it was counted', async () => {
    const count = (n: number) => (url: string) => (url.endsWith('recipient-count') ? ok({ count: n }) : ok({ sample: [] }))
    answer = count(40)
    await render(<AudiencePreview request={everyone} />)
    expect(pageText()).toContain('40 people right now')

    await render(<AudiencePreview request={learners} />)
    expect(pageText()).toContain('Counting…')
    const slow = deferred<unknown>()
    answer = () => slow.promise
    await render(<AudiencePreview request={everyone} />)
    await wait()
    expect(pageText()).toContain('Counting…')
    expect(pageText()).not.toContain('40 people')
  })
})
