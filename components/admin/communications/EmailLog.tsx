'use client'

import * as React from 'react'
import { Ban, RotateCcw, Undo2 } from 'lucide-react'
import { emailName } from '@/components/admin/communications/automation-copy'
import {
  canBlockAddress,
  canRetryEmail,
  EMAIL_STATUSES,
  explainFailure,
  explainSkip,
  isFailedEmail,
} from '@/components/admin/communications/email-status'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { apiPost } from '@/lib/api/client'
import type { AdminEmailHistoryItem, AdminEmailHistoryResult } from '@/lib/admin/communications-service'
import { formatDateTime, pluralize } from '@/lib/admin/format'

const ROUTE = '/api/admin/emails/queue'

function EmailStatusBadge({ status }: { status: string }) {
  return <AdminStatusBadge status={status} {...EMAIL_STATUSES[status]} />
}

export interface RetryAnswer {
  message: string
  /** How many went back into the queue. Not given for a single email. */
  retried?: number
}

/** Green only when something went back into the queue. */
export const retryTone = ({ retried }: RetryAnswer) => (retried === 0 ? 'info' : 'success')

/** Retries failed emails and unblocks addresses, and says what really happened. */
function useRetry(onRetried: () => void) {
  const { toast } = useAdminToast()
  /** The email being retried, or `selected` for a group. */
  const [busy, setBusy] = React.useState<string | null>(null)

  const run = async (what: string, url: string, body: object) => {
    if (busy) return false
    setBusy(what)
    const result = await apiPost<RetryAnswer>(url, body)
    setBusy(null)
    if (!result.ok) {
      toast(result.error.message, 'error')
      return false
    }
    toast(result.data.message, retryTone(result.data))
    onRetried()
    return true
  }

  return {
    busy,
    retryOne: (id: string) => run(id, `${ROUTE}/${encodeURIComponent(id)}/retry`, {}),
    unblock: (id: string) => run(id, `${ROUTE}/${encodeURIComponent(id)}/unblock`, {}),
    retrySelected: (ids: string[]) => run('selected', `${ROUTE}/retry-selected`, { ids }),
  }
}

function EmailDetails({ email }: { email: AdminEmailHistoryItem }) {
  const cause = explainFailure(email.errorMessage)
  const status = EMAIL_STATUSES[email.status]
  return (
    <>
      <div className="space-y-2">
        <EmailStatusBadge status={email.status} />
        <p className="text-sm text-admin-fg-muted">{explainSkip(email.skippedReason) ?? status?.meaning}</p>
      </div>
      {email.errorMessage && (
        <AdminAlert
          variant={isFailedEmail(email.status) ? 'danger' : 'warning'}
          title={cause ?? 'The email service gave this reason'}
          description={<span className="[overflow-wrap:anywhere]">{email.errorMessage}</span>}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <AdminDetailItem label="To" value={email.toEmail} />
        <AdminDetailItem label="Name" value={email.toName} />
        <AdminDetailItem label="Email" value={emailName(email.templateKey)} />
        <AdminDetailItem label="Tries" value={`${email.attemptCount} of ${email.maxAttempts}`} />
        <AdminDetailItem label="Queued" value={formatDateTime(email.createdAt)} />
        <AdminDetailItem label="Last change" value={formatDateTime(email.updatedAt)} />
        <AdminDetailItem label="ID" value={email.id} />
      </div>
    </>
  )
}

export interface EmailLogProps {
  /** `null` when the list could not be read. */
  history: AdminEmailHistoryResult | null
  status: string
  search: string
  /** Offers to retry failed emails: one, or the ticked ones. */
  canRetry?: boolean
}

/** Every email in the queue, newest first, with why it failed and a way to try again. */
export function EmailLog({ history, status, search, canRetry = false }: EmailLogProps) {
  const { isPending, setFilter, setSearch, setPage, refresh } = useUrlParams()
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [ticked, setTicked] = React.useState<string[]>([])
  const { busy, retryOne, retrySelected, unblock } = useRetry(refresh)
  const { toast } = useAdminToast()
  /** The emails whose addresses are about to be blocked. */
  const [blocking, setBlocking] = React.useState<AdminEmailHistoryItem[]>([])
  // Keeps the words of the question while its dialog closes.
  const [isAskingBlock, setIsAskingBlock] = React.useState(false)
  const filtersRef = React.useRef<HTMLDivElement>(null)
  const isBlocked = React.useRef(false)

  if (!history) return <AdminLoadWarning message="The list of emails could not be loaded." />

  const failedOnPage = history.items.filter((email) => isFailedEmail(email.status)).map((email) => email.id)
  // Rows of another page, and rows that were retried since, no longer count as ticked.
  const selected = ticked.filter((id) => failedOnPage.includes(id))
  const open = history.items.find((email) => email.id === openId) ?? null

  const askBlock = (emails: AdminEmailHistoryItem[]) => {
    isBlocked.current = false
    setBlocking(emails)
    setIsAskingBlock(true)
  }
  const block = async () => {
    const result = await apiPost<{ message: string }>(`${ROUTE}/block`, { ids: blocking.map((email) => email.id) })
    if (!result.ok) return result
    isBlocked.current = true
    toast(result.data.message, 'success')
    setOpenId(null)
    refresh()
    return result
  }
  const addresses = [...new Set(blocking.map((email) => email.toEmail.trim().toLowerCase()))]

  const toggle = (id: string) => setTicked(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id])

  const columns: Column<AdminEmailHistoryItem>[] = [
    {
      header: 'To',
      className: 'max-w-72',
      cell: (email) => (
        <div className="flex min-w-0 items-start gap-2.5">
          {canRetry && isFailedEmail(email.status) && (
            <label className="-m-2 flex cursor-pointer p-2">
              <input
                type="checkbox"
                checked={selected.includes(email.id)}
                onChange={() => toggle(email.id)}
                aria-label={`Select the email to ${email.toEmail}`}
                className="size-4 cursor-pointer accent-admin-accent"
              />
            </label>
          )}
          <div className="min-w-0">
            {email.toName && <p className="truncate font-semibold text-admin-fg">{email.toName}</p>}
            <p className="font-normal text-admin-fg-muted [overflow-wrap:anywhere]">{email.toEmail}</p>
          </div>
        </div>
      ),
    },
    { header: 'Email', cell: (email) => <span className="text-admin-fg">{emailName(email.templateKey)}</span> },
    {
      header: 'Status',
      className: 'max-w-72',
      cell: (email) => (
        <div className="space-y-1">
          <EmailStatusBadge status={email.status} />
          {isFailedEmail(email.status) && (
            <p className="text-admin-fg-muted">{explainFailure(email.errorMessage) ?? 'Open it to see the reason.'}</p>
          )}
          {email.skippedReason && <p className="text-admin-fg-muted">{explainSkip(email.skippedReason)}</p>}
        </div>
      ),
    },
    {
      header: 'Queued',
      cell: (email) => <span className="tabular-nums text-admin-fg-muted">{formatDateTime(email.createdAt)}</span>,
    },
  ]
  if (canRetry) {
    columns.push({
      header: 'Actions',
      isActions: true,
      headerClassName: 'text-right',
      className: 'text-right',
      // Nothing at all when nothing can be done: a phone card then leaves out the row of buttons.
      cell: (email) => (canBlockAddress(email.status) || canRetryEmail(email.status, email.skippedReason)) && (
        <div className="flex flex-wrap justify-end gap-2">
          {canBlockAddress(email.status) && (
            <AdminButton
              size="sm"
              variant="ghost"
              icon={Ban}
              disabled={busy !== null}
              aria-label={`Never send to ${email.toEmail} again`}
              onClick={() => askBlock([email])}
            >
              Never send
            </AdminButton>
          )}
          {canRetryEmail(email.status, email.skippedReason) && (
            <AdminButton
              size="sm"
              icon={RotateCcw}
              busy={busy === email.id}
              disabled={busy !== null && busy !== email.id}
              onClick={() => void retryOne(email.id)}
            >
              Retry
            </AdminButton>
          )}
        </div>
      ),
    })
  }

  return (
    <>
      <div ref={filtersRef} className="flex flex-col gap-3 sm:flex-row">
        <AdminSearchInput
          value={search}
          onValueChange={(value) => setSearch({ q: value.trim() })}
          placeholder="Search by address"
          aria-label="Search by address or template key"
          className="sm:w-72"
        />
        <AdminSelect
          aria-label="Status"
          value={status}
          onChange={(event) => setFilter({ status: event.target.value })}
          className="sm:w-44"
        >
          <option value="">Any status</option>
          {Object.entries(EMAIL_STATUSES).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </AdminSelect>
      </div>

      {canRetry && failedOnPage.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <AdminButton
            size="sm"
            variant="ghost"
            onClick={() => setTicked(selected.length === failedOnPage.length ? [] : failedOnPage)}
          >
            {selected.length === failedOnPage.length
              ? 'Clear selection'
              : `Select all ${failedOnPage.length} failed on this page`}
          </AdminButton>
          {selected.length > 0 && (
            <AdminButton
              size="sm"
              icon={RotateCcw}
              busy={busy === 'selected'}
              disabled={busy !== null && busy !== 'selected'}
              onClick={() => void retrySelected(selected)}
            >
              Retry {selected.length} selected
            </AdminButton>
          )}
          {selected.length > 0 && (
            <AdminButton
              size="sm"
              variant="ghost"
              icon={Ban}
              disabled={busy !== null}
              onClick={() => askBlock(history.items.filter((email) => selected.includes(email.id)))}
            >
              Never send to {selected.length} selected
            </AdminButton>
          )}
        </div>
      )}

      <AdminDataTable
        label="Emails"
        columns={columns}
        data={history.items}
        keyExtractor={(email) => email.id}
        loading={isPending}
        onRowClick={(email) => setOpenId(email.id)}
        rowAriaLabel={(email) => `Open the email to ${email.toEmail}`}
        emptyTitle={status || search ? 'No emails match' : 'No emails yet'}
        emptyDescription={
          status || search
            ? 'Change the search or the status.'
            : 'Every email Prodily sends is listed here, from sign-in links to broadcasts.'
        }
      />
      {history.totalPages > 1 && (
        <AdminPagination
          currentPage={history.page}
          totalPages={history.totalPages}
          pageSize={history.pageSize}
          totalItems={history.total}
          onPageChange={setPage}
          busy={isPending}
        />
      )}

      <AdminDrawer
        open={open !== null}
        onOpenChange={(isOpen) => !isOpen && setOpenId(null)}
        title={open ? emailName(open.templateKey) : ''}
        description={open?.toEmail}
        footer={
          canRetry &&
          open && (
            <>
              {canBlockAddress(open.status) && (
                <AdminButton variant="ghost" icon={Ban} disabled={busy !== null} onClick={() => askBlock([open])}>
                  Never send again
                </AdminButton>
              )}
              {open.status === 'suppressed' && (
                <AdminButton variant="ghost" icon={Undo2} disabled={busy !== null} onClick={() => void unblock(open.id)}>
                  Unblock address
                </AdminButton>
              )}
              {canRetryEmail(open.status, open.skippedReason) && (
                <AdminButton
                  variant="primary"
                  icon={RotateCcw}
                  busy={busy === open.id}
                  onClick={async () => {
                    if (await retryOne(open.id)) setOpenId(null)
                  }}
                >
                  Retry this email
                </AdminButton>
              )}
            </>
          )
        }
      >
        {open && <EmailDetails email={open} />}
      </AdminDrawer>

      <AdminConfirmDialog
        open={isAskingBlock}
        onOpenChange={setIsAskingBlock}
        title={
          addresses.length === 1 ? `Never send to ${addresses[0]} again?` : `Never send to ${pluralize(addresses.length, 'address', 'addresses')} again?`
        }
        description="No reminder, broadcast or other email goes there from now on. Sign-in and password emails still work, so nobody is locked out. You can undo this by opening one of the blocked emails."
        confirmLabel="Never send again"
        tone="danger"
        onConfirm={block}
        // The button that asked leaves with the failed mark.
        finalFocus={() => (isBlocked.current ? (filtersRef.current?.querySelector('input') ?? null) : null)}
      />
    </>
  )
}
