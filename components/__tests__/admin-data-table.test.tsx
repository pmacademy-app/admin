/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type AdminDataTableProps } from '@/components/admin/ui/AdminDataTable'
import { all, button, cleanup, click, one, press, render } from './helpers/dom'

interface Row {
  id: string
  name: string
}

const ROWS: Row[] = [
  { id: '1', name: 'Asha' },
  { id: '2', name: 'Ben' },
]
const onRowClick = vi.fn()
const onInspect = vi.fn()

const renderTable = (props: Partial<AdminDataTableProps<Row>> = {}) =>
  render(
    <AdminDataTable<Row>
      label="Users"
      data={ROWS}
      keyExtractor={(row) => row.id}
      onRowClick={onRowClick}
      rowAriaLabel={(row) => `Open ${row.name}`}
      columns={[
        { header: 'Name', accessorKey: 'name', sortable: true },
        { header: 'Pick', cell: (row) => <input type="checkbox" aria-label={`Pick ${row.name}`} /> },
      ]}
      rowActions={(row) => <AdminButton onClick={() => onInspect(row.id)}>Inspect</AdminButton>}
      {...props}
    />
  )

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const firstRow = () => one('tbody tr')

describe('AdminDataTable rows', () => {
  it.each(['Enter', ' '])('open with %j when the row itself has focus', async (key) => {
    await renderTable()
    expect(firstRow().tabIndex).toBe(0)
    expect(await press(firstRow(), key)).toBe(false)
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0])
  })

  it.each(['Enter', ' '])('leave %j to the button or checkbox inside them', async (key) => {
    await renderTable()
    for (const control of [one('tbody tr button'), one('tbody tr input')]) {
      // Prevented here would mean the control never gets its own click.
      expect(await press(control, key)).toBe(true)
    }
    expect(onRowClick).not.toHaveBeenCalled()
  })

  it('open on a click, but not on a click on something inside them', async () => {
    await renderTable()
    await click(one('tbody tr td'))
    expect(onRowClick).toHaveBeenCalledTimes(1)
    await click(one('tbody tr button'))
    await click(one('tbody tr input'))
    expect(onInspect).toHaveBeenCalledWith('1')
    expect(onRowClick).toHaveBeenCalledTimes(1)
  })

  it('open from a labelled button on the phone cards', async () => {
    await renderTable()
    expect(all('li[role="button"]')).toHaveLength(0)
    await click(button('Open Ben'))
    expect(onRowClick).toHaveBeenCalledWith(ROWS[1])
  })
})

describe('AdminDataTable states', () => {
  it('says how a column is sorted and asks for the other direction', async () => {
    const onSortChange = vi.fn()
    await renderTable({ sort: { key: 'name', dir: 'asc' }, onSortChange })
    expect(one('th').getAttribute('aria-sort')).toBe('ascending')
    await click(one('th button'))
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', dir: 'desc' })
  })

  it('shows a failure with a retry, never an empty table', async () => {
    const onRetry = vi.fn()
    await renderTable({ data: [], error: 'The users could not be loaded.', onRetry, emptyTitle: 'No users' })
    expect(one('[role="alert"]').textContent).toContain('The users could not be loaded.')
    expect(document.body.textContent).not.toContain('No users')
    await click(button('Try again'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('does not call a table empty while it is loading', async () => {
    await renderTable({ data: [], loading: true, emptyTitle: 'No users' })
    expect(document.body.textContent).not.toContain('No users')
  })
})
