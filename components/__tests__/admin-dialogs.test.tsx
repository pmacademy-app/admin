/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog, type AdminConfirmDialogProps } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { all, button, cleanup, click, deferred, one, press, render, type, wait } from './helpers/dom'

afterEach(cleanup)

function ModalPage({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <AdminButton onClick={() => setOpen(true)}>Edit</AdminButton>
      <AdminModal
        open={open}
        onClose={() => setOpen(false)}
        title="Edit announcement"
        description="Learners see it on their dashboard."
        busy={busy}
        footer={<AdminButton>Save</AdminButton>}
      >
        <input aria-label="Title" />
      </AdminModal>
    </>
  )
}

const openModal = async (props?: { busy?: boolean }) => {
  await render(<ModalPage {...props} />)
  button('Edit').focus()
  await click(button('Edit'))
  await wait(20)
}

describe('AdminModal', () => {
  it('is named by its title, described by its description and starts on the first field', async () => {
    await openModal()
    const dialog = one('[role="dialog"]')
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Edit announcement')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Learners see it on their dashboard.'
    )
    expect(document.activeElement).toBe(one('input'))
  })

  it('closes on Escape and gives focus back to what opened it', async () => {
    await openModal()
    await press(one('input'), 'Escape')
    await wait(20)
    expect(all('[role="dialog"]')).toHaveLength(0)
    expect(document.activeElement).toBe(button('Edit'))
  })

  it('cannot be closed while busy', async () => {
    await openModal({ busy: true })
    await press(one('input'), 'Escape')
    expect(button('Close').disabled).toBe(true)
    expect(all('[role="dialog"]')).toHaveLength(1)
  })

  it('leaves Escape to a list inside that has already used it', async () => {
    await openModal()
    one('input').addEventListener('keydown', (event) => event.preventDefault())
    await press(one('input'), 'Escape')
    expect(all('[role="dialog"]')).toHaveLength(1)
  })
})

describe('a confirmation opened from a drawer', () => {
  function DrawerPage() {
    const [drawer, setDrawer] = React.useState(true)
    const [confirm, setConfirm] = React.useState(false)
    return (
      <>
        <AdminDrawer open={drawer} onOpenChange={setDrawer} title="Learner">
          <AdminButton onClick={() => setConfirm(true)}>Reset progress</AdminButton>
        </AdminDrawer>
        <AdminConfirmDialog open={confirm} onOpenChange={setConfirm} title="Reset progress?" />
      </>
    )
  }

  it('one Escape closes the confirmation, the next one the drawer', async () => {
    await render(<DrawerPage />)
    await wait(20)
    await click(button('Reset progress'))
    await wait(20)

    await press(button('Cancel'), 'Escape')
    await wait(20)
    expect(all('[role="alertdialog"]')).toHaveLength(0)
    expect(all('[role="dialog"]')).toHaveLength(1)

    await press(button('Reset progress'), 'Escape')
    await wait(20)
    expect(all('[role="dialog"]')).toHaveLength(0)
  })
})

describe('AdminConfirmDialog', () => {
  const renderConfirm = async (props: Partial<AdminConfirmDialogProps>) => {
    const onOpenChange = vi.fn()
    await render(
      <AdminConfirmDialog open onOpenChange={onOpenChange} title="Send again?" confirmLabel="Send" {...props} />
    )
    return onOpenChange
  }

  it('waits for the action, then closes', async () => {
    const action = deferred()
    const onOpenChange = await renderConfirm({ onConfirm: () => action.promise })

    await click(button('Send'))
    expect(one('[role="alertdialog"]').getAttribute('aria-busy')).toBe('true')
    expect(button('Cancel').disabled).toBe(true)
    await press(one('[role="alertdialog"]'), 'Escape')
    expect(onOpenChange).not.toHaveBeenCalled()

    action.resolve()
    await wait()
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('runs the action once when the button is pressed twice', async () => {
    const onConfirm = vi.fn(() => deferred().promise)
    await renderConfirm({ onConfirm })
    await click(button('Send'))
    await click(button('Send'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a rejected promise', () => Promise.reject(new Error('The email was not sent.')), 'The email was not sent.'],
    ['an { error } answer', async () => ({ error: 'Not allowed.' }), 'Not allowed.'],
    ['a failed API result', async () => ({ ok: false, error: { message: 'Too many sends.' } }), 'Too many sends.'],
    ['a lost connection', () => Promise.reject(new TypeError('Failed to fetch')), 'Could not reach the server.'],
  ])('stays open and says why after %s', async (_case, onConfirm, message) => {
    const onOpenChange = await renderConfirm({ onConfirm })
    await click(button('Send'))
    await wait()
    expect(one('[role="alert"]').textContent).toContain(message)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(button('Send').getAttribute('aria-disabled')).not.toBe('true')
  })

  it('needs the exact text when one is asked for', async () => {
    const onConfirm = vi.fn()
    await renderConfirm({ onConfirm, confirmText: 'DELETE', confirmLabel: 'Delete' })
    expect(button('Delete').disabled).toBe(true)
    await type(one<HTMLInputElement>('input'), 'delete')
    expect(button('Delete').disabled).toBe(true)
    await type(one<HTMLInputElement>('input'), 'DELETE')
    await click(button('Delete'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('shows extra content and keeps confirm off while confirmDisabled is set', async () => {
    const onConfirm = vi.fn()
    await renderConfirm({ onConfirm, confirmDisabled: true, children: <input aria-label="Your password" /> })
    expect(all('input[aria-label="Your password"]')).toHaveLength(1)
    await click(button('Send'))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('ignores the answer to a question that was closed meanwhile', async () => {
    const action = deferred()
    const onOpenChange = vi.fn()
    const dialog = (open: boolean, title: string) => (
      <AdminConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        confirmLabel="Send"
        onConfirm={() => action.promise}
      />
    )
    await render(dialog(true, 'First'))
    await click(button('Send'))
    await render(dialog(false, 'First'))
    await render(dialog(true, 'Second'))
    action.reject(new Error('Old failure'))
    await wait()
    expect(all('[role="alert"]')).toHaveLength(0)
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})
