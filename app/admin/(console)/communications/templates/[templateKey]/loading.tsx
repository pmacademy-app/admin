import { AdminPageHeaderSkeleton, AdminPageSkeleton, AdminSectionSkeleton } from '@/components/admin/ui/AdminSkeleton'

export default function TemplateEditorLoading() {
  return (
    <AdminPageSkeleton label="the email template">
      <AdminPageHeaderSkeleton actions />
      <AdminSectionSkeleton chart />
    </AdminPageSkeleton>
  )
}
