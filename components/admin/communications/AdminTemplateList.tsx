'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileText, Pause, Play, Plus, Send } from 'lucide-react'
import { AdminCreateTemplateModal } from '@/components/admin/communications/AdminCreateTemplateModal'
import { AdminSendTestEmailModal, type TestTarget } from '@/components/admin/communications/AdminSendTestEmailModal'
import { SendProductionEmailModal } from '@/components/admin/communications/SendProductionEmailModal'
import { TemplatePauseDialog, type PauseTarget } from '@/components/admin/communications/TemplatePauseDialog'
import { TemplateStatus } from '@/components/admin/communications/TemplateStatus'
import { TEMPLATE_FILTERS, type TemplateFilter } from '@/components/admin/communications/template-filter'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import { pluralize } from '@/lib/admin/format'

const editorHref = (key: string) => `/admin/communications/templates/${encodeURIComponent(key)}`

export interface AdminTemplateListProps {
  /** The templates that match, or `null` when they could not be read. */
  templates: AdminTemplateListItem[] | null
  filter: TemplateFilter
  search: string
}

/** Every email template: who gets it, whether it can go out, and where to change it. */
export function AdminTemplateList({ templates, filter, search }: AdminTemplateListProps) {
  const router = useRouter()
  const { toast } = useAdminToast()
  const { isPending, setFilter, setSearch, refresh } = useUrlParams()
  const [testing, setTesting] = React.useState<TestTarget | null>(null)
  const [pausing, setPausing] = React.useState<PauseTarget | null>(null)
  const [isSending, setIsSending] = React.useState(false)
  const [isCreating, setIsCreating] = React.useState(false)
  // A new form for every template, so the last one does not come back.
  const [formKey, setFormKey] = React.useState(0)

  if (!templates) {
    return (
      <AdminErrorState title="The templates could not be loaded" description="Nothing was changed. Try again in a minute." />
    )
  }

  const columns: Column<AdminTemplateListItem>[] = [
    {
      header: 'Email',
      className: 'max-w-72',
      cell: (template) => (
        <div className="min-w-0">
          <Link
            href={editorHref(template.key)}
            className="font-semibold text-admin-fg hover:text-admin-accent hover:underline"
          >
            {template.name}
          </Link>
          <p className="mt-0.5 font-normal text-admin-fg-muted">{template.subjectLine || 'No subject'}</p>
        </div>
      ),
    },
    {
      header: 'Who gets it',
      className: 'max-w-80',
      cell: (template) => <p className="text-admin-fg-muted">{template.trigger}</p>,
    },
    { header: 'Status', className: 'max-w-64', cell: (template) => <TemplateStatus template={template} explain /> },
  ]

  return (
    <>
      <AdminSection
        title="Email templates"
        description="The text of every email. Open one to read or change it."
        icon={FileText}
        meta={pluralize(templates.length, 'template')}
        actions={
          <>
            <AdminButton
              size="sm"
              icon={Plus}
              onClick={() => {
                setFormKey((key) => key + 1)
                setIsCreating(true)
              }}
            >
              New template
            </AdminButton>
            <AdminButton size="sm" icon={Send} onClick={() => setIsSending(true)}>
              Send one email
            </AdminButton>
          </>
        }
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <AdminSearchInput
            value={search}
            onValueChange={(value) => setSearch({ q: value.trim() })}
            placeholder="Search name, subject or key"
            aria-label="Search templates"
            className="sm:w-72"
          />
          <AdminSelect
            aria-label="Show"
            value={filter}
            onChange={(event) => setFilter({ status: event.target.value === 'all' ? null : event.target.value })}
            className="sm:w-60"
          >
            {TEMPLATE_FILTERS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </AdminSelect>
        </div>
        <AdminDataTable
          label="Email templates"
          columns={columns}
          data={templates}
          keyExtractor={(template) => template.key}
          loading={isPending}
          onRowClick={(template) => router.push(editorHref(template.key))}
          rowAriaLabel={(template) => `Open ${template.name}`}
          rowActions={(template) => (
            <div className="flex justify-end gap-2">
              <AdminButton
                size="sm"
                variant="ghost"
                onClick={() => setTesting({ templateKey: template.key, name: template.name })}
              >
                Test
              </AdminButton>
              {template.sendable && !template.isCritical && template.isPaused !== null && (
                <AdminButton
                  size="sm"
                  icon={template.isPaused ? Play : Pause}
                  onClick={() =>
                    setPausing({ key: template.key, name: template.name, isPaused: Boolean(template.isPaused) })
                  }
                >
                  {template.isPaused ? 'Resume' : 'Pause'}
                </AdminButton>
              )}
            </div>
          )}
          emptyTitle="No templates match"
          emptyDescription="Change the search or the filter."
        />
      </AdminSection>

      <AdminSendTestEmailModal target={testing} onClose={() => setTesting(null)} />
      <TemplatePauseDialog
        target={pausing}
        onClose={() => setPausing(null)}
        onDone={(message) => {
          toast(message, 'success')
          refresh()
        }}
      />
      <SendProductionEmailModal isOpen={isSending} onClose={() => setIsSending(false)} />
      <AdminCreateTemplateModal
        key={formKey}
        open={isCreating}
        onClose={() => setIsCreating(false)}
        onCreated={(message) => {
          toast(message, 'info')
          refresh()
        }}
      />
    </>
  )
}
