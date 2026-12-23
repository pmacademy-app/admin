/** @vitest-environment jsdom */
import * as React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { all, cleanup, render, type } from './helpers/dom'
import { AudienceFilters } from '@/components/admin/communications/AudienceFilters'

afterEach(cleanup)

it('changes the audience only once a whole date is typed', async () => {
  const onChange = vi.fn()
  await render(<AudienceFilters filters={{}} onChange={onChange} />)
  const [from] = all<HTMLInputElement>('input[type="date"]')
  await type(from, '0002-12-01')
  expect(onChange).not.toHaveBeenCalled()
  await type(from, '2026-12-01')
  expect(onChange).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(onChange.mock.calls[0][0])).toContain('2026-12-01')
})
